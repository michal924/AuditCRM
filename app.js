// ============================================================
// Audit CRM — Main Application
// ============================================================

const MY_AUDITOR = "Rzeźnik Michał";

let allAudits = [];
let currentAudit = null;
let currentStatus = null;
let currentProforma = null;
let currentPlanSent = false; // czy plan audytu (zaproszenie) oznaczony jako wysłany
let currentPlanSentDate = null; // wybrana data wysłania (YYYY-MM-DD)
let currentSettleStatus = "Nierozliczony"; // status rozliczenia w modalu
let currentSettleDate = null;   // data rozliczenia (YYYY-MM-DD) gdy Rozliczony
let importParsed = [];
let sortCol = "PlannedCUDate";
let sortDir = 1; // 1 = ASC, -1 = DESC
let isEditMode = false;
let originalAuditDate = null;
let originalPlanKey = "";   // godziny + miejsce audytu przy wejściu w edycję (zmiana → pytanie o aktualizację wydarzenia w Outlooku)
function planKeyOf(a) { return [a.StartTime, a.EndTime, a.SiteAddress, a.SiteCity, a.SitePostal].map(v => v || "").join("|"); }  // śledzi oryginał daty AuditDateStart przy wejściu w tryb edycji
let planAuditRequested = false; // true tylko gdy użytkownik świadomie kliknął "Zaplanuj audyt"
let calDayFilter = null; // "YYYY-MM-DD" — filtr tabeli do jednego dnia (z bocznego kalendarzyka)

// ============================================================
// MAPOWANIA (zgodne z 03_Import-QuarterlyPlan.py)
// ============================================================
const AUDITOR_MAP = {
  "rzeznik, mr. (michal)":                     MY_AUDITOR,
  "rzeznik, mr.  (michal)":                    MY_AUDITOR,
  "rzeźnik michał":                             MY_AUDITOR,
  "rzeznik michal":                             MY_AUDITOR,
  "meler, mr. lm (leszek)":                    "Meler Leszek",
  "meler, mr. lm (leszek) ":                   "Meler Leszek",
  "meler, miss (monika)":                       "Meler Monika",
  "meler, miss  (monika)":                      "Meler Monika",
  "chojnacki, mr.  (ireneusz)":                 "Chojnacki Ireneusz",
  "wieczorek, mr.  (przemyslaw)":               "Wieczorek Przemysław",
  "wieczorek, mrs.  (alicja)":                  "Wieczorek Alicja",
  "kozak, mrs. ak (agnieszka)":                 "Kozak Agnieszka",
  "kret, mr. dk (daniel)":                      "Kret Daniel",
  "dabrowski, mr.  (lukasz)":                   "Dąbrowski Łukasz",
  "dabrowski łukasz":                           "Dąbrowski Łukasz",
  "mysiak, mrs.  (weronika)":                   "Mysiak Weronika",
  "stachura, mrs. ks (krystyna) dr.":           "Stachura Krystyna",
  "marczewski, mr. lm (lukasz)":                "Marczewski Łukasz",
  "kedziora-urbanowicz, mrs. aku (agnieszka)":  "Kędziora-Urbanowicz Agnieszka",
  "siutaj, mr.  (wieslaw)":                     "Siutaj Wiesław",
  "piechota edyta":                             "Piechota Edyta",
  "stanko, mr. ms (pawel)":                     "Stanko Paweł",
};

const SPG_TO_PROGRAM = {
  "fsc chain of custody (coc)": "FSC CoC",
  "pefc - chain of custody":    "PEFC CoC",
  "kzr inig":                   "KZR INiG",
  "sure-eu_pl":                 "SURE",
  "sure-eu":                    "SURE",
  "eudr":                       "EUDR",
};

const AUDIT_TYPE_MAP = {
  "surveillance announced":  "Surveillance announced",
  "re-assessment":           "Re-assessment",
  "re-certification audit":  "Re-Certification Audit",
  "certification audit":     "Certification Audit",
  "extension audit":         "Extension Audit",
  "main":                    "Main",
  "change of scope":         "Change of scope",
};

function normAuditor(name) {
  if (!name || String(name).trim() === "" || String(name).toLowerCase() === "nan") return "";
  return AUDITOR_MAP[String(name).trim().toLowerCase()] || String(name).trim();
}

function normProgram(spg) {
  if (!spg) return "";
  return SPG_TO_PROGRAM[String(spg).trim().toLowerCase()] || String(spg).trim();
}

function normAuditType(t) {
  if (!t) return "";
  return AUDIT_TYPE_MAP[String(t).trim().toLowerCase()] || String(t).trim();
}

function safeStr(val) {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  return ["nan","nat","none","undefined","null"].includes(s.toLowerCase()) ? "" : s;
}

function safeDate(val) {
  if (!val) return null;
  try {
    if (typeof val === "number") {
      const d = new Date(Math.round((val - 25569) * 86400 * 1000));
      return d.toISOString().substring(0, 10) + "T00:00:00Z";
    }
    const d = new Date(val);
    if (isNaN(d)) return null;
    return d.toISOString().substring(0, 10) + "T00:00:00Z";
  } catch { return null; }
}

function detectQuarter(val) {
  const d = safeDate(val);
  if (!d) return "";
  const month = new Date(d).getMonth() + 1;
  return `Q${Math.ceil(month / 3)}`;
}

function detectYear(val) {
  const d = safeDate(val);
  if (!d) return new Date().getFullYear();
  return new Date(d).getFullYear();
}

function detectMode(days) {
  const n = parseFloat(days);
  return (!isNaN(n) && n <= 0.25) ? "Online" : "On-site";
}

// ============================================================
// INIT
// ============================================================
async function init() {
  const account = await initAuth();

  if (!account) {
    show("page-login");
    document.getElementById("btn-login").onclick = login;
    return;
  }

  document.getElementById("nav-user").textContent = account.name || account.username;
  document.getElementById("btn-logout").onclick = logout;
  LfaTheme.init();
  TestEnvModule.init();

  show("page-app");
  hide("page-login");

  setupNav();
  setupFilters();
  setupModal();
  setupImport();
  setupAddAudit();
  setupChanges();
  DevModule.setup();
  SettleModule.setup();
  WsadModule.setup();
  FinanceModule.setup();
  DashboardModule.setup();
  DelegModule.setup();
  ClientsModule.setup();

  await loadAudits();
  try { DashboardModule.render(); } catch (e) { console.warn("Pulpit:", e); }
}

// ============================================================
// NAWIGACJA
// ============================================================
function setupNav() {
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const view = btn.dataset.view;
      document.querySelectorAll(".view").forEach(v => v.classList.add("hidden"));
      document.getElementById(`view-${view}`).classList.remove("hidden");
      if (view === "myaudits")  { restoreFilters(); renderTable(); SideCalModule.render(); }
      if (view === "checkaudit") renderAuditorsTable();
      if (view === "changes")    renderChangesTable();
      if (view === "opieka")     OpiekaModule.render();
      if (view === "mapa")       MapModule.render();
      if (view === "kalendarz")  AuditCalModule.render();
      if (view === "planowanie" && window.PlanningModule) PlanningModule.render();
      if (view === "finanse")    { FinanceModule.render(); DelegModule.render(); }
      if (view === "pulpit")     DashboardModule.render();
      if (view === "klienci")    ClientsModule.render();
    };
  });
}

// ============================================================
// ŁADOWANIE DANYCH
// ============================================================
// Status „Invoice” wycofany (Michał 2026-10-07): istniejące wpisy przestawiane na SCHEDULED przy pierwszym załadowaniu
async function migrateInvoiceStatus() {
  const todo = (allAudits || []).filter(a => a.AuditStatus === "Invoice");
  if (!todo.length) return;
  let ok = 0;
  for (const a of todo) { try { await updateAudit(a.Id, { AuditStatus: "SCHEDULED" }); a.AuditStatus = "SCHEDULED"; ok++; } catch (e) { console.warn("Invoice→SCHEDULED", a.Id, e.message); } }
  renderTable();
  showToast(`Status Invoice wycofany: ${ok}/${todo.length} audytów przestawiono na SCHEDULED`, ok === todo.length ? "success" : "warn");
}

async function loadAudits() {
  document.getElementById("audits-tbody").innerHTML =
    '<tr><td colspan="14" class="loading">Ładowanie danych...</td></tr>';
  try {
    allAudits = await fetchAllAudits();
    await CertModule.load();
    renderTable();
    try { SideCalModule.render(); } catch {}
    migrateInvoiceStatus();
    try { ClientsModule.load(); } catch {}
    try { if (!document.getElementById("view-pulpit").classList.contains("hidden")) DashboardModule.render(); } catch {}
  } catch (e) {
    document.getElementById("audits-tbody").innerHTML =
      `<tr><td colspan="14" class="loading">Błąd: ${e.message}</td></tr>`;
  }
}

// ============================================================
// FILTRY — z persystencją w localStorage
// ============================================================
const FILTERS_KEY = "auditFilters_v3";
const MULTI_KEYS  = ["quarter", "month", "year", "program", "status", "certbody", "plan", "settle"];
const MULTI_LABELS = { quarter: "Kwartał", month: "Miesiąc", year: "Rok", program: "Program", status: "Status", certbody: "Jednostka", plan: "Plan audytu", settle: "Rozliczenie" };

// Jednostka certyfikująca. Puste/stare rekordy = CUC (domyślnie), bez potrzeby backfillu.
function certBodyOf(a) { return (a && a.CertBody) ? a.CertBody : "CUC"; }
// Podmioty zlecające: jednostki certyfikujące + LogisticFit (zlecenia od spółki dla LF Assurance, Michał 2026-10-04)
const BODY_KEYS = ["CUC", "SGS", "LF"];
const BODY_INFO = { CUC: { cls: "cuc", short: "CU", label: "CUC", full: "Control Union" }, SGS: { cls: "sgs", short: "SGS", label: "SGS", full: "SGS" }, LF: { cls: "lf", short: "LF", label: "LogisticFit", full: "LogisticFit Sp. z o.o." } };
function bodyKey(a) { const b = certBodyOf(a); return BODY_INFO[b] ? b : "CUC"; }
function bodyCls(a) { return BODY_INFO[bodyKey(a)].cls; }
function bodyLabel(a) { return BODY_INFO[bodyKey(a)].label; }

// Status → token CSS (gradacja jasności wiersza). Puste = planned (najmocniejszy).
function statusKey(s) {
  const map = { PLANNED: "planned", SCHEDULED: "planned", CHANGE: "change", DONE: "done", REJECTED: "rejected" };
  return map[s] || "planned";
}

// ── ROZLICZENIE — helpery (koszty + wynagrodzenie) ──
// ── Planowanie: godziny i miejsce audytu ──
const DEFAULT_AUDIT_HOURS = 8;
function hasSite(a) { return !!(a && (a.SiteAddress || a.SiteCity)); }
// Miejsce audytu: osobny adres, a gdy brak — adres rejestrowy
function siteParts(a) { return hasSite(a) ? [a.SiteAddress, a.SiteCity, a.SitePostal] : [a.Address, a.City, a.PostalCode]; }
function siteText(a) { return siteParts(a).filter(Boolean).join(", "); }
// Trasa w Mapach Google: na iPhone otwiera aplikację Google Maps (i CarPlay), na komputerze wersję w przeglądarce
function routeUrl(a) { const t = siteText(a); return t ? "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(t) : ""; }
// Skrzynki, do których idzie zaproszenie na audyt (blokują się wszystkie kalendarze). Organizator jest pomijany.
const INVITE_ATTENDEES = [
  { address: "michal@logisticfit.com",   name: "LogisticFit" },
  { address: "office@logisticfit.com",   name: "LogisticFit Office" },
  { address: "michal@lfassurance.com",   name: "LF Assurance" },
  // office@lfassurance.com jeszcze nie istnieje. Powstanie jako alias, wtedy dopisać tutaj.
];
function organizerEmail() { try { return (msalInstance.getAllAccounts()[0] || {}).username || ""; } catch { return ""; } }
function addHours(hhmm, h) { const [H, M] = String(hhmm).split(":").map(Number); const t = (H * 60 + (M || 0) + h * 60) % (24 * 60); return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); }
function timeLabel(a) { return a && a.StartTime ? a.StartTime + (a.EndTime ? "–" + a.EndTime : "") : ""; }
function settleStatusOf(a) { return (a && a.SettleStatus) ? a.SettleStatus : "Nierozliczony"; }
// Miesiąc rozliczenia „RRRR-MM”: SettleMonth (przeniesione do innego miesiąca) albo miesiąc daty audytu LF
function settleMonthOf(a) { return (a && a.SettleMonth) || (a && a.AuditDateStart ? String(a.AuditDateStart).substring(0, 7) : null); }
function monthLabel(ym) { const m = parseInt(String(ym || "").substring(5, 7)); return m ? ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"][m - 1] + " " + String(ym).substring(0, 4) : "—"; }
function settleMonthMoved(a) { return !!(a && a.SettleMonth && a.AuditDateStart && a.SettleMonth !== String(a.AuditDateStart).substring(0, 7)); }
function settleNum(v) { const n = parseFloat(v); return isNaN(n) ? 0 : n; }
function settleCalc(a) {
  const km = settleNum(a.SettleKm);
  const rate = (a.SettleKmRate != null && a.SettleKmRate !== "") ? settleNum(a.SettleKmRate) : 1.15;
  const r2 = x => Math.round(x * 100) / 100;
  const kmCost = r2(km * rate);
  const costs = r2(kmCost + settleNum(a.SettleHotel) + settleNum(a.SettleHighway) + settleNum(a.SettleOther) + settleNum(a.SettleTickets));
  const f = settleFeeOf(a);
  return { km, rate, kmCost, costs, fee: f.fee, feeAuto: f.auto, total: r2(costs + f.fee) };
}
function fmtPLN(n) {
  return (Math.round((n || 0) * 100) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
}
// Etykieta statusu zależna od jednostki: "Wysłany do CU" / "Wysłany do SGS" (wartość w SP jest jedna)
function settleBodyName(a) { const k = bodyKey(a); return k === "LF" ? "LogisticFit" : BODY_INFO[k].short; }
function settleStatusLabel(a) {
  const s = settleStatusOf(a);
  return s === "Wysłany do CU" ? "Wysłany do " + settleBodyName(a) : s;
}
function settleBadge(a) {
  const s = settleStatusOf(a);
  const cls = s === "Rozliczony" ? "done" : s === "Wysłany do CU" ? "sent" : "open";
  return '<span class="settle-badge ' + cls + '">' + escHtml(settleStatusLabel(a)) + '</span>';
}
function settleSetText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
function renderSettleView(a) {
  const c = settleCalc(a);
  const has = v => v != null && v !== "";
  settleSetText("m-s-route",   a.SettleRoute || "—");
  settleSetText("m-s-km",      has(a.SettleKm) ? String(a.SettleKm) : "—");
  settleSetText("m-s-rate",    c.rate.toFixed(2));
  settleSetText("m-s-kmcost",  c.km ? fmtPLN(c.kmCost) : "—");
  settleSetText("m-s-hotel",   has(a.SettleHotel)   ? fmtPLN(a.SettleHotel)   : "—");
  settleSetText("m-s-highway", has(a.SettleHighway) ? fmtPLN(a.SettleHighway) : "—");
  settleSetText("m-s-other",   has(a.SettleOther)   ? fmtPLN(a.SettleOther)   : "—");
  settleSetText("m-s-tickets", has(a.SettleTickets) ? fmtPLN(a.SettleTickets) : "—");
  settleSetText("m-s-fee",     has(a.SettleFee) ? fmtPLN(a.SettleFee) : isEudrDO(a) ? (c.fee ? fmtPLN(c.fee) + (has(a.SettleDayRate) ? " (usługa EUDR DO, stawka wynegocjowana)" : " (usługa EUDR, podmiot DO)") : "— (brak stawki EUDR DO)") : (isMeeting(a) && !isPaidTraining(a)) ? "— (spotkanie: tylko koszty)" : c.fee ? fmtPLN(c.fee) + " (" + settleNum(a.AuditDays) + " dni × " + dayRateSource(a) + ")" : "— (brak stawki dziennej)");
  settleSetText("m-s-travel",  has(a.SettleTravelDays) && settleNum(a.SettleTravelDays) ? "+" + settleNum(a.SettleTravelDays) + " dni" : "—");
  syncRateLabel(a);
  settleSetText("m-s-dayrate", isEudrDO(a)
    ? (has(a.SettleDayRate) ? fmtPLN(a.SettleDayRate) + " (wynegocjowana)" : getDayRates().CUC_EUDR_DO != null ? fmtPLN(getDayRates().CUC_EUDR_DO) + " (cennik EUDR DO)" : "—")
    : has(a.SettleDayRate) ? fmtPLN(a.SettleDayRate) + (isEudrCU(a) ? " (wynegocjowana)" : "") : (dayRateOf(a) != null ? fmtPLN(dayRateOf(a)) + " (" + dayRateSource(a) + ")" : "—"));
  settleSetText("m-s-basis",   a.SettleFeeBasis || "—");
  settleSetText("m-s-note",    a.SettleNote || "—");
  settleSetText("m-s-month",   settleMonthMoved(a) ? monthLabel(a.SettleMonth) + " (przeniesiony)" : "wg daty audytu");
  settleSetText("m-s-costs",   fmtPLN(c.costs));
  settleSetText("m-s-total",   fmtPLN(c.total));
}
// Kompaktowy nagłówek sekcji Rozliczenie (status + Razem) — widoczny gdy sekcja zwinięta
// Rozbicie kosztów (chipy) — widoczne w zwiniętej sekcji bez klikania "Rozlicz audyt"
function settleBreakHtml(obj) {
  const c = settleCalc(obj);
  const item = (label, val, cls) => '<span class="sb-item' + (cls ? " " + cls : "") + '"><span class="sb-l">' + label + '</span><span class="sb-v">' + val + '</span></span>';
  const parts = [];
  if (obj.SettleRoute) parts.push(item("Trasa", escHtml(obj.SettleRoute), "sb-wide"));
  if (c.km) parts.push(item("Km", c.km + " × " + c.rate.toFixed(2) + " = " + fmtPLN(c.kmCost)));
  if (settleNum(obj.SettleHotel))   parts.push(item("Hotel", fmtPLN(obj.SettleHotel)));
  if (settleNum(obj.SettleHighway)) parts.push(item("Autostrada", fmtPLN(obj.SettleHighway)));
  if (settleNum(obj.SettleOther))   parts.push(item("Inne", fmtPLN(obj.SettleOther)));
  if (settleNum(obj.SettleTickets)) parts.push(item("Bilety", fmtPLN(obj.SettleTickets)));
  parts.push(item("Koszty", fmtPLN(c.costs), "sb-sum"));
  if (c.fee) parts.push(item("Wynagrodzenie", fmtPLN(c.fee)));
  parts.push(item("Razem", fmtPLN(c.total), "sb-total"));
  if (obj.SettleFeeBasis) parts.push(item("Obrót / opłata", escHtml(obj.SettleFeeBasis)));
  if (obj.SettleNote) parts.push('<span class="sb-item sb-note">' + escHtml(obj.SettleNote) + '</span>');
  const hasAny = !!(c.km || c.costs || c.fee || obj.SettleRoute || obj.SettleFeeBasis || obj.SettleNote);
  return hasAny ? parts.join("") : '<span class="sb-empty">Brak wpisanych kosztów — kliknij „Rozlicz audyt".</span>';
}
function updateSettleHead(a) {
  const s = settleStatusOf(a), c = settleCalc(a);
  const st = document.getElementById("settle-head-status");
  if (st) { st.textContent = settleStatusLabel(a); st.className = "settle-badge " + (s === "Rozliczony" ? "done" : s === "Wysłany do CU" ? "sent" : "open"); }
  settleSetText("settle-head-total", (c.total || c.costs) ? fmtPLN(c.total) : "—");
  const br = document.getElementById("settle-head-break"); if (br) br.innerHTML = settleBreakHtml(a);
}
// Przeliczenie na żywo w trybie edycji
// Pole stawki w rozliczeniu: dla EUDR DO to stawka za usługę, w pozostałych przypadkach stawka dzienna; wpisana = wynegocjowana, ma pierwszeństwo
function syncRateLabel(a) {
  const lbl = document.getElementById("lbl-s-dayrate"), inp = document.getElementById("e-s-dayrate"); if (!lbl || !inp) return;
  const r = getDayRates();
  if (isEudrDO(a)) { lbl.textContent = "Stawka za usługę"; inp.placeholder = r.CUC_EUDR_DO != null ? r.CUC_EUDR_DO + " wg cennika" : "wg cennika"; inp.title = "EUDR, podmiot w łańcuchu dostaw (DO): stała opłata za usługę. Puste = cennik. Wpisz, jeśli wynegocjowano inną stawkę."; }
  else if (isEudrCU(a)) { lbl.textContent = "Stawka dzienna"; inp.placeholder = r.CUC_EUDR != null ? r.CUC_EUDR + " wg cennika" : "wg cennika"; inp.title = "EUDR, operator lub importer: stawka dzienna. Puste = cennik. Wpisz, jeśli wynegocjowano inną stawkę."; }
  else { lbl.textContent = "Stawka dzienna"; inp.placeholder = "wg cennika"; inp.title = "Puste = stawka podmiotu z cennika (CU 1500, CU łączony FSC+PEFC 2100, SGS 800). Wpisana ma pierwszeństwo."; }
}
function updateSettleCalcFromInputs() {
  const g = id => { const el = document.getElementById(id); return el ? el.value : ""; };
  const tmp = { SettleKm: g("e-s-km"), SettleKmRate: g("e-s-rate"), SettleHotel: g("e-s-hotel"),
    SettleHighway: g("e-s-highway"), SettleOther: g("e-s-other"), SettleTickets: g("e-s-tickets"), SettleFee: g("e-s-fee"),
    SettleDayRate: g("e-s-dayrate"), AuditDays: g("e-days"), EudrRole: g("e-eudr-role") || (currentAudit && currentAudit.EudrRole), CertBody: g("e-certbody") || (currentAudit && currentAudit.CertBody), Program: currentAudit && currentAudit.Program, AuditType: g("e-type") || (currentAudit && currentAudit.AuditType) };
  const c = settleCalc(tmp);
  syncRateLabel(tmp);
  settleSetText("m-s-kmcost", c.km ? fmtPLN(c.kmCost) : "—");
  settleSetText("m-s-costs",  fmtPLN(c.costs));
  settleSetText("m-s-total",  fmtPLN(c.total));
  settleSetText("settle-head-total", (c.total || c.costs) ? fmtPLN(c.total) : "—");
  // Rozbicie w nagłówku odświeżane na żywo podczas edycji (z tekstem trasy/uwag z pól)
  const br = document.getElementById("settle-head-break");
  if (br) br.innerHTML = settleBreakHtml(Object.assign({}, tmp, { SettleRoute: g("e-s-route"), SettleFeeBasis: g("e-s-basis"), SettleNote: g("e-s-note") }));
}

function getSelectedMulti(key) {
  return [...document.querySelectorAll(`#filter-${key}-panel input[type=checkbox]:checked`)].map(cb => cb.value);
}

function updateMultiBtn(key) {
  const sel = getSelectedMulti(key);
  const btn = document.getElementById(`filter-${key}-btn`);
  if (!btn) return;
  const label = MULTI_LABELS[key];
  // Dla filtra rozliczenia wartość "Wysłany do CU" obejmuje też SGS → pokaż neutralnie
  const show1 = (key === "settle" && sel[0] === "Wysłany do CU") ? "Wysłany do jednostki" : sel[0];
  btn.textContent = sel.length === 0 ? label : sel.length === 1 ? show1 : `${label} (${sel.length})`;
  btn.classList.toggle("filter-multi-active", sel.length > 0);
  // Filtr jednostki w kolorze jednostki (CU granat / SGS mosiądz), gdy wybrana dokładnie jedna
  if (key === "certbody") { if (sel.length === 1) btn.dataset.body = sel[0]; else delete btn.dataset.body; }
  const clr = document.getElementById("btn-clear-filters");
  if (clr) clr.classList.toggle("has-filters", MULTI_KEYS.some(k => getSelectedMulti(k).length > 0) || !!(document.getElementById("search") || {}).value);
}

function saveFilters() {
  const state = { search: document.getElementById("search").value };
  MULTI_KEYS.forEach(key => { state[key] = getSelectedMulti(key); });
  try { localStorage.setItem(FILTERS_KEY, JSON.stringify(state)); } catch {}
}

function restoreFilters() {
  try {
    const raw = localStorage.getItem(FILTERS_KEY);
    if (!raw) return;
    const state = JSON.parse(raw);
    const search = document.getElementById("search");
    if (search && state.search !== undefined) search.value = state.search;
    MULTI_KEYS.forEach(key => {
      if (!Array.isArray(state[key])) return;
      document.querySelectorAll(`#filter-${key}-panel input[type=checkbox]`).forEach(cb => {
        cb.checked = state[key].includes(cb.value);
      });
      updateMultiBtn(key);
    });
  } catch {}
}

function setupFilters() {
  restoreFilters();

  document.getElementById("search").addEventListener("input", () => { saveFilters(); renderTable(); });

  // Wspólny setup dla wszystkich multi-select filtrów
  MULTI_KEYS.forEach(key => {
    const btn   = document.getElementById(`filter-${key}-btn`);
    const panel = document.getElementById(`filter-${key}-panel`);
    btn.addEventListener("click", e => {
      e.stopPropagation();
      // Zamknij pozostałe panele
      MULTI_KEYS.forEach(k => { if (k !== key) document.getElementById(`filter-${k}-panel`).classList.add("hidden"); });
      panel.classList.toggle("hidden");
    });
    panel.querySelectorAll("input[type=checkbox]").forEach(cb => {
      cb.addEventListener("change", () => { updateMultiBtn(key); saveFilters(); renderTable(); });
    });
  });

  // Klik poza dropdownem zamyka wszystkie
  document.addEventListener("click", e => {
    if (!e.target.closest(".filter-multi-wrap")) {
      MULTI_KEYS.forEach(key => { document.getElementById(`filter-${key}-panel`).classList.add("hidden"); });
    }
  });

  document.getElementById("btn-clear-filters").onclick = () => {
    document.getElementById("search").value = "";
    MULTI_KEYS.forEach(key => {
      document.querySelectorAll(`#filter-${key}-panel input[type=checkbox]`).forEach(cb => { cb.checked = false; });
      updateMultiBtn(key);
    });
    calDayFilter = null; // wyczyść też filtr dnia z bocznego kalendarzyka
    saveFilters();
    renderTable();
    try { SideCalModule.refresh(); } catch {}
  };

  document.getElementById("auditors-quarter").addEventListener("change", renderAuditorsTable);
  document.getElementById("auditors-year").addEventListener("change", renderAuditorsTable);
}

// Miesiąc audytu do filtra: data audytu LF, a gdy jej brak — planowana data CU ("01".."12")
function auditMonthKey(a) { const d = a.AuditDateStart || a.PlannedCUDate; return d ? String(d).substring(5, 7) : ""; }

function getFilters() {
  return {
    search:   document.getElementById("search").value.toLowerCase(),
    quarters: getSelectedMulti("quarter"),
    months:   getSelectedMulti("month"),
    years:    getSelectedMulti("year"),
    programs: getSelectedMulti("program"),
    statuses: getSelectedMulti("status"),
    certbodies: getSelectedMulti("certbody"),
    plans: getSelectedMulti("plan"),
    settles: getSelectedMulti("settle"),
  };
}

// Normalizuj program do porównania (FSC CoC ↔ FSC, PEFC CoC ↔ PEFC)
function normProgramKey(p) {
  if (!p) return "";
  return p.replace(/\s*CoC$/i, "").trim().toUpperCase();
}
// Audyt łączony (np. FSC CoC + PEFC CoC w jednym dniu u CU): programy rozdzielone „+”
function programsOf(a) { return String((a && a.Program) || "").split("+").map(x => x.trim()).filter(Boolean); }
function hasProgram(a, key) { return programsOf(a).some(q => normProgramKey(q) === normProgramKey(key)); }
function isCombinedAudit(a) { return hasProgram(a, "FSC") && hasProgram(a, "PEFC"); }
const COMBINED_PROGRAM = "FSC CoC + PEFC CoC";

// Czy audyt trwa w dniu k („RRRR-MM-DD”): od daty LF przez wszystkie dni audytowe — tak samo liczy boczny kalendarz
function auditCoversDay(a, k) {
  const s0 = String(a.AuditDateStart || "").substring(0, 10); if (!s0 || s0 > k) return false;
  const e = new Date(s0 + "T12:00:00"); e.setDate(e.getDate() + Math.max(1, Math.ceil(parseFloat(a.AuditDays) || 1)) - 1);
  const ek = e.getFullYear() + "-" + String(e.getMonth() + 1).padStart(2, "0") + "-" + String(e.getDate()).padStart(2, "0");
  return k <= ek;
}
function applyFilters(audits) {
  // Wybrany dzień w kalendarzyku: pokaż DOKŁADNIE to, co kalendarz (wszystkie moje audyty w tym dniu, bez odwołanych),
  // niezależnie od wyszukiwarki i filtrów — inaczej tabela pisała „brak audytów”, a kalendarz pokazywał audyt (Michał 2026-11-14)
  if (calDayFilter) return audits.filter(a => a.AuditStatus !== "REJECTED" && auditCoversDay(a, calDayFilter));
  const f = getFilters();
  return audits.filter(a => {
    if (f.search       && !((a.Title || "").toLowerCase().includes(f.search))) return false;
    // Rekord bez terminu (brak daty LF i daty CU) nie ma miesiąca ani kwartału, więc te filtry go nie ukrywają (Michał 2026-11-10)
    const undated = !a.AuditDateStart && !a.PlannedCUDate;
    if (f.quarters.length > 0 && !undated && !f.quarters.includes(a.Quarter)) return false;
    if (f.months.length > 0 && !undated && !f.months.includes(auditMonthKey(a))) return false;
    if (f.years.length > 0    && !f.years.includes(String(a.Year))) return false;
    if (f.programs.length > 0 && !f.programs.some(p => hasProgram(a, p))) return false;
    if (f.statuses.length > 0 && !f.statuses.includes(a.AuditStatus)) return false;
    if (f.certbodies.length > 0 && !f.certbodies.includes(certBodyOf(a))) return false;
    if (f.plans.length > 0) {
      const sent = !!a.PlanSentDate;
      const ok = (sent && f.plans.includes("Wysłany")) || (!sent && f.plans.includes("Niewysłany"));
      if (!ok) return false;
    }
    if (f.settles.length > 0 && !f.settles.includes(settleStatusOf(a))) return false;
    return true;
  });
}

// ============================================================
// RENDER TABELI AUDYTÓW (tylko moje)
// ============================================================
function sortAudits(arr) {
  return [...arr].sort((a, b) => {
    let va = sortCol === "_certTo" ? CertModule.certToOf(a) : a[sortCol];
    let vb = sortCol === "_certTo" ? CertModule.certToOf(b) : b[sortCol];
    // Puste wartości (brak daty itp.) zawsze na koniec — niezależnie od kierunku sortowania
    const aEmpty = va === null || va === undefined || va === "";
    const bEmpty = vb === null || vb === undefined || vb === "";
    if (aEmpty && bEmpty) return 0;
    if (aEmpty) return 1;
    if (bEmpty) return -1;
    // Daty: string ISO — porównuj leksykograficznie
    if (typeof va === "string") va = va.toLowerCase();
    if (typeof vb === "string") vb = vb.toLowerCase();
    if (va < vb) return -1 * sortDir;
    if (va > vb) return  1 * sortDir;
    return 0;
  });
}

function setSort(col) {
  if (sortCol === col) {
    sortDir = -sortDir;
  } else {
    sortCol = col;
    sortDir = 1;
  }
  renderTable();
}

function renderSortIcons() {
  document.querySelectorAll("#audits-table thead th[data-sort]").forEach(th => {
    const col = th.dataset.sort;
    const base = th.dataset.label || th.textContent.replace(/[↑↓ ]/g, "").trim();
    th.textContent = base + (sortCol === col ? (sortDir === 1 ? " ↑" : " ↓") : "");
  });
}

function renderTable() {
  const myAudits = allAudits.filter(a => a.AuditorName === MY_AUDITOR);
  const filtered = sortAudits(applyFilters(myAudits));
  updateStats(filtered);
  renderSortIcons();
  try { SideCalModule.refresh(); } catch {}

  const tbody = document.getElementById("audits-tbody");

  // Wiersz informacyjny: pozycje spoza audytów dla wybranego dnia (opieka + Outlook)
  let extrasRow = "", dayNote = "";
  if (calDayFilter) {
    const f = getFilters();
    const active = f.search || ["quarters", "months", "years", "programs", "statuses", "certbodies", "plans", "settles"].some(k => f[k].length);
    if (active) dayNote = `<tr class="day-info-row"><td colspan="14"><div class="day-info"><span class="day-info-title">📅 ${new Date(calDayFilter + "T12:00:00").toLocaleDateString("pl-PL")}: pokazuję wszystkie audyty z tego dnia. Wyszukiwarka i filtry nie działają, dopóki wybrany jest dzień.</span></div></td></tr>`;
    let ex = null; try { ex = SideCalModule.dayExtras(calDayFilter); } catch {}
    if (ex && (ex.custody || (ex.outlook && ex.outlook.length))) {
      const items = [];
      if (ex.custody) items.push(`<span class="di-item di-custody">👨‍👦 Opieka: ${escHtml(ex.custody)}</span>`);
      (ex.outlook || []).forEach(o => items.push(`<span class="di-item di-ext">📆 ${o.time ? escHtml(o.time) + " " : ""}${escHtml(o.subject)}</span>`));
      const dLbl = new Date(calDayFilter + "T12:00:00").toLocaleDateString("pl-PL");
      extrasRow = `<tr class="day-info-row"><td colspan="14"><div class="day-info"><span class="day-info-title">📅 ${dLbl} — poza audytami:</span>${items.join("")}</div></td></tr>`;
    }
  }

  if (!filtered.length) {
    tbody.innerHTML = dayNote + (extrasRow
      ? '<tr><td colspan="14" class="loading" style="padding:10px 0 2px">Brak audytów tego dnia — ale masz zaplanowane:</td></tr>' + extrasRow
      : '<tr><td colspan="14" class="loading">' + (calDayFilter ? "Brak audytów tego dnia" : "Brak wyników") + '</td></tr>');
    return;
  }

  const NCOLS = 14; // liczba kolumn tabeli
  tbody.innerHTML = dayNote + filtered.map(a => {
    // Barwa wiersza = jednostka (CUC niebieski / SGS pomarańcz), jasność = status
    const bodyCls = "row-body-" + window.bodyCls(a);
    const stCls   = "row-st-" + statusKey(a.AuditStatus);
    const rowClass = bodyCls + " " + stCls;
    const notesSnippet = a.Notes
      ? '<span class="notes-preview">' + escHtml(a.Notes.length > 50 ? a.Notes.substring(0,50)+'…' : a.Notes) + '</span>'
      : '<span class="notes-empty">—</span>';
    const custodyMark = custodyBadge(a);
    const aid = a.Id;
    const notesBlock = a.Notes
      ? '<div class="rp-notes"><span class="rp-label">Notatki</span><p class="rp-notes-text">' + escHtml(a.Notes).replace(/\n/g,'<br>') + '</p></div>'
      : '';
    // Blok "Rozliczenie" — status + kwoty (podgląd pod audytem)
    const sc = settleCalc(a);
    const hasSettle = [a.SettleRoute, a.SettleKm, a.SettleHotel, a.SettleHighway, a.SettleOther, a.SettleTickets, a.SettleFee, a.SettleFeeBasis, a.SettleNote]
      .some(v => v != null && v !== "");
    const sv = (label, val) => '<span class="rp-sv"><b>' + label + ':</b> ' + val + '</span>';
    const settleBlock =
      '<div class="rp-settle"><span class="rp-label">Rozliczenie</span> ' + settleBadge(a) +
      (a.SettleDate ? ' <span class="rp-settle-date">' + escHtml(formatDate(a.SettleDate)) + '</span>' : '') +
      (hasSettle
        ? '<div class="rp-settle-vals">' +
            (a.SettleRoute ? sv('Trasa', escHtml(a.SettleRoute)) : '') +
            (sc.km ? sv('Km', sc.km + ' → ' + fmtPLN(sc.kmCost)) : '') +
            (settleNum(a.SettleHotel)   ? sv('Hotel', fmtPLN(a.SettleHotel)) : '') +
            (settleNum(a.SettleHighway) ? sv('Autostrada', fmtPLN(a.SettleHighway)) : '') +
            (settleNum(a.SettleOther)   ? sv('Inne', fmtPLN(a.SettleOther)) : '') +
            (settleNum(a.SettleTickets) ? sv('Bilety', fmtPLN(a.SettleTickets)) : '') +
            sv('Koszty', fmtPLN(sc.costs)) +
            (sc.fee ? sv('Wynagr.', fmtPLN(sc.fee)) : '') +
            '<span class="rp-sv rp-sv-total"><b>Razem:</b> ' + fmtPLN(sc.total) + '</span>' +
            (a.SettleFeeBasis ? sv('Obrót/opłata', escHtml(a.SettleFeeBasis)) : '') +
            (a.SettleNote ? '<span class="rp-sv rp-sv-note">' + escHtml(a.SettleNote) + '</span>' : '') +
          '</div>'
        : '') +
      '</div>';
    return '' +
    '<tr class="audit-row ' + rowClass + '" data-id="' + aid + '" onclick="openModal(' + aid + ')">' +
      '<td class="prj-col">' + escHtml(a.ProjectID || '—') + '</td>' +
      '<td class="firma-col">' + escHtml(a.Title || '—') + '</td>' +
      '<td class="program-col">' + certBodyBadge(a) + ' ' + programBadge(a.Program) + '</td>' +
      '<td>' + (a.AuditType ? shortType(a.AuditType) : '—') + '</td>' +
      '<td class="date-col">' + (formatDate(a.PlannedCUDate) || '—') + '</td>' +
      '<td class="date-col">' + formatDate(a.AuditDateStart) + custodyMark + (a.StartTime && a.AuditDateStart ? '<small class="time-sub">🕘 ' + escHtml(timeLabel(a)) + '</small>' : '') + '</td>' +
      '<td class="date-col cert-col" onclick="event.stopPropagation(); CertModule.openForAudit(' + aid + ')">' + CertModule.cellHtml(a) + '</td>' +
      '<td>' + escHtml(a.City || '—') + '</td>' +
      '<td class="' + (a.AuditMode === 'Online' ? 'mode-online' : 'mode-onsite') + '">' + (a.AuditMode === 'Online' ? '💻' : '📍') + ' ' + (a.AuditMode || '—') + '</td>' +
      '<td>' + statusBadge(a.AuditStatus) + '</td>' +
      '<td>' + proformaBadge(a.Proforma) + '</td>' +
      '<td class="plan-col">' + (a.PlanSentDate ? '<span class="plan-sent" title="Zaproszenie wysłane ' + escHtml(formatDate(a.PlanSentDate)) + '">✅ ' + escHtml(formatDate(a.PlanSentDate)) + '</span>' : '') + '</td>' +
      '<td class="settle-col">' + settleBadge(a) + '</td>' +
      '<td class="notes-col">' + notesSnippet + '</td>' +
    '</tr>' +
    '<tr class="row-preview-wrap" id="preview-' + aid + '" style="display:none">' +
      '<td colspan="' + NCOLS + '" class="row-preview-td">' +
        '<div class="row-preview">' +
          '<div class="rp-header">' +
            '<div class="rp-header-left">' +
              '<span class="rp-company">' + escHtml(a.Title || '—') + '</span>' +
              '<span class="rp-prj">PRJ ' + escHtml(a.ProjectID || '—') + '</span>' +
              certBodyBadge(a) +
              programBadge(a.Program) +
            '</div>' +
            '<div class="rp-header-right">' +
              '<button class="btn-rp-edit" onclick="event.stopPropagation(); openModal(' + aid + ')">✏️ Edytuj</button>' +
              '<button class="btn-rp-close" onclick="event.stopPropagation(); toggleRowPreview(' + aid + ')">✕</button>' +
            '</div>' +
          '</div>' +
          '<div class="rp-fields">' +
            '<div class="rp-field"><span class="rp-label">Typ</span><span class="rp-val">' + escHtml(a.AuditType ? shortType(a.AuditType) : '—') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Status</span><span class="rp-val">' + statusBadge(a.AuditStatus) + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Proforma</span><span class="rp-val">' + proformaBadge(a.Proforma) + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Data CU</span><span class="rp-val">' + (formatDate(a.PlannedCUDate) || '—') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Cert. ważny do</span><span class="rp-val cert-col" onclick="event.stopPropagation(); CertModule.openForAudit(' + aid + ')">' + CertModule.cellHtml(a) + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Data audytu LF</span><span class="rp-val">' + (formatDate(a.AuditDateStart) || '—') + custodyMark + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Miasto</span><span class="rp-val">' + escHtml(a.City || '—') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Tryb</span><span class="rp-val">' + (a.AuditMode === 'Online' ? '💻 Online' : '📍 On-site') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Audytor</span><span class="rp-val">' + escHtml(a.AuditorName || '—') + '</span></div>' +
            '<div class="rp-field rp-field-wide"><span class="rp-label">Adres</span><span class="rp-val">' + escHtml([a.Address, a.PostalCode, a.City].filter(Boolean).join(', ') || '—') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Telefon</span><span class="rp-val">' + (a.Phone ? '<a href="tel:' + escHtml(a.Phone) + '">' + escHtml(a.Phone) + '</a>' : '—') + '</span></div>' +
            '<div class="rp-field"><span class="rp-label">Komórka</span><span class="rp-val">' + (a.Mobile ? '<a href="tel:' + escHtml(a.Mobile) + '">' + escHtml(a.Mobile) + '</a>' : '—') + '</span></div>' +
            '<div class="rp-field rp-field-wide"><span class="rp-label">Email</span><span class="rp-val">' + (a.ClientEmail ? '<a href="mailto:' + escHtml(a.ClientEmail) + '">' + escHtml(a.ClientEmail) + '</a>' : '—') + '</span></div>' +
          '</div>' +
          settleBlock +
          notesBlock +
        '</div>' +
      '</td>' +
    '</tr>';
  }).join("") + extrasRow;
}

// Znacznik kolizji z opieką nad Szymonem — tylko dla audytów Rzeźnik Michał
function custodyBadge(a) {
  try {
    if (a.AuditorName !== MY_AUDITOR || !a.AuditDateStart) return "";
    if (!window.OpiekaModule || !window.OpiekaModule.dayInfo) return "";
    const info = window.OpiekaModule.dayInfo(a.AuditDateStart);
    if (!info.father) return "";
    return ` <span class="op-conflict" title="Opieka nad Szymonem: ${info.reason} — sprawdź dostępność">👨‍👦</span>`;
  } catch { return ""; }
}

// Pokaż/ukryj ikonę dziecka przy dacie (formularz, szczegóły audytu)
function setDateCustodyIcon(iconId, dateVal, auditorName) {
  const elIcon = document.getElementById(iconId);
  if (!elIcon) return;
  let show = false, reason = "";
  try {
    const auditorOk = !auditorName || auditorName === MY_AUDITOR;
    if (auditorOk && dateVal && window.OpiekaModule && window.OpiekaModule.dayInfo) {
      const info = window.OpiekaModule.dayInfo(dateVal);
      show = info.father; reason = info.reason;
    }
  } catch {}
  if (show) {
    elIcon.title = `Opieka nad Szymonem: ${reason}`;
    elIcon.classList.remove("hidden");
  } else {
    elIcon.classList.add("hidden");
  }
}

// ── Podgląd dostępności dnia przy planowaniu audytu (opieka + inne audyty + Outlook) ──
function sameDayAudits(dateStr) {
  const out = [];
  const list = Array.isArray(allAudits) ? allAudits : [];
  list.forEach(a => {
    if (a.AuditorName !== MY_AUDITOR || !a.AuditDateStart) return;
    if (currentAudit && a.Id === currentAudit.Id) return; // pomiń edytowany rekord
    const start = new Date(String(a.AuditDateStart).substring(0,10) + "T12:00:00");
    const n = Math.max(1, Math.ceil(parseFloat(a.AuditDays) || 1));
    for (let i = 0; i < n; i++) {
      const dd = new Date(start); dd.setDate(dd.getDate() + i);
      const k = `${dd.getFullYear()}-${String(dd.getMonth()+1).padStart(2,"0")}-${String(dd.getDate()).padStart(2,"0")}`;
      if (k === dateStr) { out.push(a); break; }
    }
  });
  return out;
}

async function fetchOutlookDay(dateStr) {
  let token;
  try { token = await getGraphToken(); } catch { return null; }
  if (!token) return null;
  const start = new Date(dateStr + "T00:00:00"); const end = new Date(start); end.setDate(end.getDate() + 1);
  const url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${start.toISOString()}&endDateTime=${end.toISOString()}` +
    `&$select=subject,start,end,isAllDay,showAs&$top=50&$orderby=start/dateTime`;
  try {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="Europe/Warsaw"' } });
    if (!r.ok) return null;
    const data = await r.json();
    return data.value || [];
  } catch { return null; }
}

async function renderDayBusy(boxId, dateStr) {
  const box = document.getElementById(boxId);
  if (!box) return;
  if (!dateStr) { box.classList.add("hidden"); box.classList.remove("busy"); box.innerHTML = ""; box.dataset.day = ""; return; }
  box.dataset.day = dateStr;
  const d = new Date(dateStr + "T12:00:00");
  const p2 = n => String(n).padStart(2, "0");

  // Część synchroniczna: opieka + inne audyty tego dnia
  const rows = [];
  let custody = null;
  try { if (window.OpiekaModule && OpiekaModule.dayInfo) { const i = OpiekaModule.dayInfo(d); if (i.father) custody = i.reason; } } catch {}
  if (custody) rows.push(`<div class="db-row db-custody">👨‍👦 Opieka nad Szymonem <span class="db-sub">${escHtml(custody)}</span></div>`);
  sameDayAudits(dateStr).forEach(a => {
    rows.push(`<div class="db-row db-audit ${bodyCls(a)}">📋 ${a.StartTime ? escHtml(a.StartTime) + " " : ""}${escHtml(a.Title || "Audyt")} <span class="db-sub">${bodyLabel(a)} · ${escHtml(a.Program || "?")}</span></div>`);
  });
  const staticHtml = rows.join("");
  box.classList.remove("hidden");
  box.innerHTML = staticHtml + `<div class="db-row db-muted">📆 sprawdzam Outlook…</div>`;

  // Część async: Outlook
  const evs = await fetchOutlookDay(dateStr);
  if (box.dataset.day !== dateStr) return; // data zmieniona w międzyczasie
  let extHtml = "";
  let extBusy = false;
  if (evs === null) {
    extHtml = `<div class="db-row db-muted">📆 Outlook — nie udało się sprawdzić</div>`;
  } else {
    evs.filter(e => e.showAs !== "free").forEach(e => {
      extBusy = true;
      let t = "";
      if (!e.isAllDay && e.start && e.start.dateTime) { const x = new Date(e.start.dateTime); if (!isNaN(x)) t = p2(x.getHours()) + ":" + p2(x.getMinutes()) + " "; }
      extHtml += `<div class="db-row db-ext">📆 ${t}${escHtml(e.subject || "(bez tytułu)")}</div>`;
    });
  }
  const anyBusy = rows.length > 0 || extBusy;
  const dow = d.getDay();
  let head = "";
  if (!anyBusy) head = (dow === 0 || dow === 6)
    ? `<div class="db-row db-free">Weekend — brak zajęć w Outlooku</div>`
    : `<div class="db-row db-free">✓ Dzień wolny — brak audytów, opieki i spotkań</div>`;
  box.innerHTML = head + staticHtml + extHtml;
  box.classList.toggle("busy", anyBusy);
}

function updateStats(audits) {
  document.getElementById("stat-total").textContent = audits.length;
  document.getElementById("stat-planned").textContent =
    audits.filter(a => a.AuditStatus === "SCHEDULED").length;
  { const el = document.getElementById("stat-toplan"); if (el) el.textContent = audits.filter(a => a.AuditStatus === "PLANNED").length; }
  document.getElementById("stat-done").textContent =
    audits.filter(a => a.AuditStatus === "DONE").length;
  document.getElementById("stat-proforma").textContent =
    audits.filter(a => a.AuditStatus === "DONE" && a.Proforma === "Brak").length;
}

// ============================================================
// RENDER TABELI AUDYTORÓW (check audyt)
// ============================================================
function renderAuditorsTable() {
  const q = document.getElementById("auditors-quarter").value;
  const y = document.getElementById("auditors-year").value;

  const filtered = allAudits.filter(a => {
    if (q && a.Quarter !== q) return false;
    if (y && String(a.Year) !== y) return false;
    return true;
  });

  const programs = ["FSC","PEFC","KZR INiG","SURE","EUDR"];
  const map = {};

  filtered.forEach(a => {
    const name = a.AuditorName || "—";
    if (!map[name]) { map[name] = { total: 0 }; programs.forEach(p => { map[name][p] = 0; }); }
    const progKey = normProgramKey(a.Program); // normalizuj: "FSC CoC" → "FSC"
    if (map[name][progKey] !== undefined) map[name][progKey]++;
    else map[name][progKey] = 1;
    map[name].total++;
  });

  const sorted = Object.entries(map).sort((a,b) => b[1].total - a[1].total);
  const tbody = document.getElementById("auditors-tbody");

  if (!sorted.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="loading">Brak danych</td></tr>';
    return;
  }

  tbody.innerHTML = sorted.map(([name, counts]) => `
    <tr class="${name === MY_AUDITOR ? 'my-row' : ''}">
      <td>${name}${name === MY_AUDITOR ? ' ★' : ''}</td>
      ${programs.map(p => `<td>${counts[p] || "—"}</td>`).join("")}
      <td><strong>${counts.total}</strong></td>
    </tr>
  `).join("");
}

// ============================================================
// MODAL SZCZEGÓŁÓW
// ============================================================
function setupModal() {
  document.getElementById("modal-close").onclick = requestCloseModal;
  document.getElementById("modal-overlay").onclick = e => {
    // W trybie edycji klik w tło nie zamyka okna — łatwo stracić wpisane zmiany (Michał 2026-11-05)
    if (e.target === document.getElementById("modal-overlay") && !isEditMode) closeModal();
  };
  document.getElementById("btn-edit-audit").onclick = enterEditMode;
  setupPlanReader();
  document.getElementById("e-site-same").addEventListener("change", e => document.getElementById("e-site-fields").classList.toggle("hidden", e.target.checked));
  document.getElementById("e-certbody").addEventListener("change", e => { if (currentAudit) document.getElementById("row-eudr-role").classList.toggle("hidden", !isEudrCU(Object.assign({}, currentAudit, { CertBody: e.target.value }))); });
  document.getElementById("btn-cancel-edit").onclick = cancelEditMode;

  document.querySelectorAll(".status-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".status-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentStatus = btn.dataset.val;
    };
  });
  document.querySelectorAll(".proforma-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".proforma-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentProforma = btn.dataset.val;
    };
  });
  document.querySelectorAll(".plan-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".plan-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentPlanSent = btn.dataset.val === "yes";
      const di = document.getElementById("plan-sent-date");
      if (currentPlanSent) {
        // Domyślnie: istniejąca data wysłania, inaczej dziś — z możliwością zmiany
        const existing = currentAudit && currentAudit.PlanSentDate ? currentAudit.PlanSentDate.substring(0,10) : "";
        di.value = di.value || existing || new Date().toISOString().substring(0,10);
        currentPlanSentDate = di.value;
        di.classList.remove("hidden");
      } else {
        currentPlanSentDate = null;
        di.classList.add("hidden");
      }
    };
  });
  document.getElementById("plan-sent-date").addEventListener("change", e => {
    currentPlanSentDate = e.target.value || null;
  });
  // Rozliczenie — status (3 stany) + data przy "Rozliczony" + przeliczanie na żywo
  document.querySelectorAll(".settle-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".settle-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentSettleStatus = btn.dataset.val;
      const sd = document.getElementById("settle-date");
      if (currentSettleStatus === "Rozliczony") {
        const existing = currentAudit && currentAudit.SettleDate ? String(currentAudit.SettleDate).substring(0, 10) : "";
        sd.value = sd.value || existing || new Date().toISOString().substring(0, 10);
        currentSettleDate = sd.value;
        sd.classList.remove("hidden");
      } else {
        currentSettleDate = null;
        sd.classList.add("hidden");
      }
    };
  });
  document.getElementById("settle-date").addEventListener("change", e => { currentSettleDate = e.target.value || null; });
  ["e-s-km", "e-s-rate", "e-s-hotel", "e-s-highway", "e-s-other", "e-s-tickets", "e-s-fee", "e-s-dayrate", "e-days"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateSettleCalcFromInputs);
  });
  document.getElementById("e-eudr-role").addEventListener("change", updateSettleCalcFromInputs);
  // "Rozlicz audyt" — rozwija sekcję rozliczenia, włącza edycję i ustawia kursor w pierwszym polu
  document.getElementById("btn-settle-audit").addEventListener("click", () => {
    if (!currentAudit) return;
    if (window.settleFieldsMissing) {
      showToast("Najpierw skonfiguruj kolumny rozliczeń (📊 Rozliczenie CU → ⚙️)", "warn");
      return;
    }
    const body = document.getElementById("settle-body");
    body.classList.remove("hidden");
    if (!isEditMode) enterEditMode();
    body.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => { const f = document.getElementById("e-s-route"); if (f) f.focus(); }, 250);
  });
  document.getElementById("btn-save").onclick = saveChanges;
  document.getElementById("btn-delete-audit").onclick = deleteCurrentAudit;
  { const bc = document.getElementById("btn-cancel-audit"); if (bc) bc.onclick = cancelCurrentAudit; }
  { const br = document.getElementById("btn-reschedule-audit"); if (br) br.onclick = () => {
      const eb = document.getElementById("btn-edit-audit"); if (eb && !isEditMode) eb.click();
      setTimeout(() => { const d = document.getElementById("e-date"); if (d) { d.scrollIntoView({ block: "center" }); d.focus(); } }, 60); }; }
  document.getElementById("btn-merge-audit").onclick = mergeCurrentAudit;
  document.getElementById("btn-deleg-audit").onclick = () => { if (currentAudit) DelegModule.openStatement(currentAudit); };

  // Zmiana daty w trybie edycji → aktualizuj kwartał i rok
  document.getElementById("e-date").addEventListener("change", e => {
    const val = e.target.value;
    if (val) {
      document.getElementById("m-quarter").textContent = detectQuarter(val);
      document.getElementById("m-year").textContent    = detectYear(val);
      setDateCustodyIcon("m-date-icon", val, currentAudit ? currentAudit.AuditorName : null);
    }
    renderDayBusy("e-daybusy", val);
    updatePlanAuditBtn(val);
  });

  document.getElementById("btn-plan-audit").addEventListener("click", () => {
    // Ustaw status na PLANNED i zaznacz że użytkownik chce wysłać zaproszenie
    const dateVal = document.getElementById("e-date").value;
    if (!dateVal) {
      showToast("Najpierw wpisz datę audytu LF", "warn");
      document.getElementById("e-date").focus();
      return;
    }
    planAuditRequested = true;
    // Ustaw status na PLANNED jeśli jeszcze nie jest
    currentStatus = "PLANNED";
    document.querySelectorAll(".status-btn").forEach(b => b.classList.toggle("active", b.dataset.val === "PLANNED"));
    const btn = document.getElementById("btn-plan-audit");
    btn.classList.add("scheduled");
    btn.textContent = "📅 Zaplanowano — wyślij zaproszenie";
    btn.title = `Przy zapisaniu wyślij zaproszenie (${formatDate(dateVal)}) do kalendarzy: ${INVITE_ATTENDEES.map(m => m.address).join(", ")}`;
    showToast("📅 Gotowe — kliknij Zapisz aby wysłać zaproszenie do kalendarzy", "success");
  });
}

function updatePlanAuditBtn(dateVal) {
  const btn = document.getElementById("btn-plan-audit");
  if (!btn) return;
  // Nie zmieniamy wyglądu przycisku automatycznie — tylko po świadomym kliknięciu.
  // Aktualizujemy tylko tytuł (tooltip) z nową datą.
  if (dateVal) {
    btn.title = `Kliknij aby zaplanować audyt (${formatDate(dateVal)}) i wysłać zaproszenie do kalendarzy: ${INVITE_ATTENDEES.map(m => m.address).join(", ")}`;
  } else {
    btn.title = `Przy zapisaniu daty wyślij zaproszenie do kalendarzy: ${INVITE_ATTENDEES.map(m => m.address).join(", ")}`;
  }
}

function openModal(id) {
  const a = allAudits.find(x => x.Id === id);
  if (!a) return;
  currentAudit = a;
  refreshMergeButton(a);
  { const bc = document.getElementById("btn-cancel-audit"); if (bc) bc.classList.toggle("hidden", a.AuditStatus === "REJECTED"); }
  { const br = document.getElementById("btn-reschedule-audit"); if (br) br.classList.toggle("hidden", a.AuditStatus === "REJECTED" || a.AuditStatus === "DONE"); }
  { const b = document.getElementById("btn-deleg-audit"); if (b) { const ok = DelegModule.eligible(a); b.classList.toggle("hidden", !ok); if (ok) b.textContent = a.DelegNo ? "📄 Oświadczenie " + a.DelegNo : "📄 Oświadczenie o delegacji"; } }
  currentStatus = a.AuditStatus;
  currentProforma = a.Proforma;
  currentPlanSent = !!a.PlanSentDate;

  document.getElementById("modal-title").textContent = a.Title || "—";
  document.getElementById("m-prj").textContent       = a.ProjectID || "—";
  document.getElementById("m-program").textContent   = a.Program || "—";
  document.getElementById("row-eudr-role").classList.toggle("hidden", !isEudrCU(a));
  document.getElementById("m-eudr-role").textContent = EUDR_ROLE_LABEL[a.EudrRole || "Operator"];
  document.getElementById("m-certbody").textContent   = certBodyOf(a);
  document.getElementById("m-type").textContent      = isMeeting(a) ? "—" : (a.AuditType || "—");
  { const mk = document.getElementById("m-kind"); if (mk) mk.textContent = kindOf(a); }
  document.getElementById("m-standard").textContent  = (a.Standard || "—").replace(/\n/g, " | ");
  document.getElementById("m-address").textContent   = a.Address || "—";
  const cityFull = `${a.City || ""} ${a.PostalCode || ""}`.trim();
  document.getElementById("m-city").textContent      = cityFull || "—";

  // Link do trasy w mapach
  { const ms = document.getElementById("m-site"); if (ms) ms.textContent = hasSite(a) ? siteText(a) : "jak adres rejestrowy";
    const mt = document.getElementById("m-time"); if (mt) mt.textContent = timeLabel(a) ? timeLabel(a) + (a.EndTime ? "" : " (koniec: " + addHours(a.StartTime, DEFAULT_AUDIT_HOURS) + ")") : "—"; }
  const mapsLink = document.getElementById("m-maps-link");
  const addrParts = siteParts(a).filter(Boolean);   // trasa prowadzi do miejsca audytu
  if (addrParts.length) {
    const q = encodeURIComponent(addrParts.join(", "));
    const isApple = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && !window.MSStream;
    mapsLink.href = isApple
      ? `https://maps.apple.com/?daddr=${q}`
      : `https://www.google.com/maps/dir/?api=1&destination=${q}`;
    mapsLink.classList.remove("hidden");
  } else {
    mapsLink.classList.add("hidden");
  }
  document.getElementById("m-email").textContent     = a.ClientEmail || "—";
  document.getElementById("m-phone").textContent     = a.Phone || "—";
  document.getElementById("m-mobile").textContent    = a.Mobile || "—";
  document.getElementById("m-date").textContent      = formatDate(a.AuditDateStart);
  setDateCustodyIcon("m-date-icon", a.AuditDateStart, a.AuditorName);
  document.getElementById("m-days").textContent      = a.AuditDays != null ? `${a.AuditDays} dni` : "—";
  document.getElementById("m-mode").textContent      = a.AuditMode || "—";
  document.getElementById("m-quarter").textContent   = a.Quarter || "—";
  document.getElementById("m-year").textContent      = a.Year || "—";
  document.getElementById("m-auditor").textContent   = a.AuditorName || "—";
  document.getElementById("m-cu").textContent        = formatDate(a.PlannedCUDate);
  { const cs = CertModule.forAudit(a);
    document.getElementById("m-certvalid").textContent = cs.length
      ? cs.map(c => CertModule.schemeInfo(c.Scheme).label + ": " + (formatDate(c.ValidTo) || "—") + " · " + CertModule.statusOf(c).text).join(" | ")
      : (formatDate(a.CertValidTo) || "brak danych (zakładka Certyfikaty)"); }
  document.getElementById("m-notes").textContent     = a.Notes || "—";

  // Rozliczenie — widok + status
  renderSettleView(a);
  currentSettleStatus = settleStatusOf(a);
  currentSettleDate = a.SettleDate ? String(a.SettleDate).substring(0, 10) : null;
  document.querySelectorAll(".settle-btn").forEach(b => b.classList.toggle("active", b.dataset.val === currentSettleStatus));
  // Przycisk "Wysłany do …" nazywa jednostkę tego audytu (CU lub SGS)
  const sentBtn = document.querySelector('.settle-btn[data-val="Wysłany do CU"]');
  if (sentBtn) sentBtn.textContent = "📤 Wysłany do " + settleBodyName(a);
  const settleDateEl = document.getElementById("settle-date");
  settleDateEl.value = currentSettleDate || "";
  settleDateEl.classList.toggle("hidden", currentSettleStatus !== "Rozliczony");
  // Kompaktowy nagłówek rozliczenia (sekcja domyślnie zwinięta — rozwija ją "Rozlicz audyt")
  updateSettleHead(a);
  document.getElementById("settle-body").classList.add("hidden");

  document.querySelectorAll(".status-btn").forEach(b => b.classList.toggle("active", b.dataset.val === a.AuditStatus));
  document.querySelectorAll(".proforma-btn").forEach(b => b.classList.toggle("active", b.dataset.val === a.Proforma));
  document.querySelectorAll(".plan-btn").forEach(b => b.classList.toggle("active", b.dataset.val === (a.PlanSentDate ? "yes" : "no")));
  const psDate = a.PlanSentDate ? a.PlanSentDate.substring(0,10) : "";
  const planDateEl = document.getElementById("plan-sent-date");
  planDateEl.value = psDate;
  planDateEl.classList.toggle("hidden", !a.PlanSentDate);
  currentPlanSentDate = a.PlanSentDate ? psDate : null;
  // Raport wysłany do jednostki (puste = jeszcze nie); pole niedostępne, gdy brak nowszych kolumn
  const rsEl = document.getElementById("report-sent-date");
  rsEl.value = a.ReportSentDate ? String(a.ReportSentDate).substring(0, 10) : "";
  rsEl.disabled = !!window.settleRateFieldMissing;

  show("modal-overlay");
}

function enterEditMode() {
  if (!currentAudit) return;
  const a = currentAudit;
  isEditMode = true;
  originalAuditDate = a.AuditDateStart ? a.AuditDateStart.substring(0, 10) : "";
  document.getElementById("e-address").value = a.Address || "";
  document.getElementById("e-city").value    = a.City || "";
  { const same = !hasSite(a); document.getElementById("e-site-same").checked = same;
    document.getElementById("e-site-address").value = a.SiteAddress || ""; document.getElementById("e-site-city").value = a.SiteCity || ""; document.getElementById("e-site-postal").value = a.SitePostal || "";
    document.getElementById("e-site-fields").classList.toggle("hidden", same);
    document.getElementById("e-start").value = a.StartTime || ""; document.getElementById("e-end").value = a.EndTime || "";
    originalPlanKey = planKeyOf(a); }
  document.getElementById("e-postal").value  = a.PostalCode || "";
  document.getElementById("e-email").value   = a.ClientEmail || "";
  document.getElementById("e-phone").value   = a.Phone || "";
  document.getElementById("e-mobile").value  = a.Mobile || "";
  document.getElementById("e-date").value    = originalAuditDate;
  document.getElementById("e-days").value    = a.AuditDays != null ? a.AuditDays : "";
  { const ek = document.getElementById("e-kind"), et = document.getElementById("e-type");
    if (ek) ek.value = kindOf(a);
    if (et) { const t = isMeeting(a) ? "" : (a.AuditType || ""); if (t && ![...et.options].some(o => o.value === t)) et.add(new Option(t, t)); et.value = t; }
    syncKindType("e-kind", "e-type-row"); }
  document.getElementById("e-mode").value    = a.AuditMode || "On-site";
  document.getElementById("e-certbody").value = certBodyOf(a);
  document.getElementById("e-eudr-role").value = a.EudrRole === "DO" ? "DO" : "Operator";
  document.getElementById("e-cu").value      = a.PlannedCUDate ? a.PlannedCUDate.substring(0, 10) : "";
  document.getElementById("e-notes").value   = a.Notes || "";
  // Rozliczenie — pola edycji
  const hv = v => (v != null && v !== "") ? v : "";
  document.getElementById("e-s-route").value   = a.SettleRoute || "";
  document.getElementById("e-s-km").value      = hv(a.SettleKm);
  document.getElementById("e-s-rate").value    = (a.SettleKmRate != null && a.SettleKmRate !== "") ? a.SettleKmRate : "1.15";
  document.getElementById("e-s-hotel").value   = hv(a.SettleHotel);
  document.getElementById("e-s-highway").value = hv(a.SettleHighway);
  document.getElementById("e-s-other").value   = hv(a.SettleOther);
  document.getElementById("e-s-tickets").value = hv(a.SettleTickets);
  document.getElementById("e-s-fee").value     = hv(a.SettleFee);
  { const el = document.getElementById("e-s-dayrate"); if (el) el.value = hv(a.SettleDayRate); const t = document.getElementById("e-s-travel"); if (t) t.value = hv(a.SettleTravelDays); }
  document.getElementById("e-s-basis").value   = a.SettleFeeBasis || "";
  document.getElementById("e-s-note").value    = a.SettleNote || "";
  { const el = document.getElementById("e-s-month"); if (el) el.value = a.SettleMonth || ""; }
  updateSettleCalcFromInputs();
  // Edycja zawsze pokazuje pola rozliczenia (stawka dzienna, wynagrodzenie, koszty), bez szukania przycisku „Rozlicz audyt”
  if (!window.settleFieldsMissing) { const sb = document.getElementById("settle-body"); if (sb) sb.classList.remove("hidden"); }
  document.getElementById("modal-overlay").classList.add("edit-mode");
  editSnapshot = editStateSnapshot();
  updatePlanAuditBtn(originalAuditDate);
  renderDayBusy("e-daybusy", originalAuditDate || "");
}

function cancelEditMode() {
  isEditMode = false;
  originalAuditDate = null;
  document.getElementById("modal-overlay").classList.remove("edit-mode");
  // Przywróć link mapy jeśli jest adres
  const a = currentAudit;
  if (a && [a.Address, a.City, a.PostalCode].some(Boolean)) {
    document.getElementById("m-maps-link").classList.remove("hidden");
  }
  const btn = document.getElementById("btn-plan-audit");
  if (btn) btn.classList.remove("scheduled");
  renderDayBusy("e-daybusy", "");
  const sb = document.getElementById("settle-body"); if (sb) sb.classList.add("hidden");
  if (currentAudit) updateSettleHead(currentAudit);
}

// Audyt łączony z dwóch istniejących wpisów (np. KORA: FSC + PEFC tego samego dnia). Zostaje bieżący, drugi usuwany.
function findMergePartner(a) {
  if (!a || isMeeting(a)) return null;
  const d = (x) => String(x.AuditDateStart || x.PlannedCUDate || "").substring(0, 10);
  return (allAudits || []).find(b => b.Id !== a.Id && bodyKey(b) === bodyKey(a) && !isMeeting(b)
    && ((a.ProjectID && String(a.ProjectID) === String(b.ProjectID)) || (a.Title && b.Title && a.Title.trim().toLowerCase() === b.Title.trim().toLowerCase()))
    && d(a) && d(a) === d(b) && normProgramKey(a.Program) !== normProgramKey(b.Program) && !a.Program.includes("+") && !String(b.Program || "").includes("+")) || null;
}
function refreshMergeButton(a) {
  const btn = document.getElementById("btn-merge-audit"); if (!btn) return;
  const p = findMergePartner(a);
  btn.classList.toggle("hidden", !p);
  if (p) btn.title = "Scal z wpisem: " + (p.Title || "") + " · " + (p.Program || "") + " · " + formatDate(p.AuditDateStart || p.PlannedCUDate);
}
async function mergeCurrentAudit() {
  const a = currentAudit; const b = a && findMergePartner(a); if (!b) return;
  const progs = [a, b].sort((x, y) => (normProgramKey(x.Program) === "FSC" ? -1 : 1) - (normProgramKey(y.Program) === "FSC" ? -1 : 1)).map(x => x.Program);
  const label = (a.Title || "—") + "\n" + progs.join(" + ") + " · " + formatDate(a.AuditDateStart || a.PlannedCUDate);
  if (!confirm("Scalić w jeden audyt łączony?\n\n" + label + "\n\nDrugi wpis zostanie usunięty, jego koszty i notatki przeniesione (gdy w tym wpisie puste).")) return;
  const fields = { Program: progs.join(" + "), Standard: [a.Standard, b.Standard].filter(Boolean).join(" / ") || null,
    AuditDays: Math.max(settleNum(a.AuditDays), settleNum(b.AuditDays)) || null, Notes: [a.Notes, b.Notes].filter(Boolean).join("\n") || null };
  if (!window.settleFieldsMissing) ["SettleRoute", "SettleKm", "SettleKmRate", "SettleHotel", "SettleHighway", "SettleOther", "SettleTickets", "SettleFee", "SettleFeeBasis", "SettleNote"]
    .forEach(k => { if ((a[k] == null || a[k] === "") && b[k] != null && b[k] !== "") fields[k] = b[k]; });
  if ((a.ProjectID == null || a.ProjectID === "") && b.ProjectID) fields.ProjectID = b.ProjectID;
  const btn = document.getElementById("btn-merge-audit"); btn.disabled = true;
  try {
    await updateAudit(a.Id, fields); await deleteAudit(b.Id);
    Object.assign(a, fields); allAudits = allAudits.filter(x => x.Id !== b.Id);
    closeModal(); renderTable(); showToast("🔗 Scalono w audyt łączony: " + (a.Title || ""), "success");
  } catch (e) { showToast("Nie udało się scalić: " + (e.message || e), "error"); }
  finally { btn.disabled = false; }
}

// Usunięcie wpisu (np. duplikat po imporcie). Potwierdzenie z nazwą i datą — bez cofania.
// Odwołanie audytu: status REJECTED → zwalnia dzień w kalendarzu/planowaniu i odwołuje zaproszenia w Outlooku; odwołany nie wchodzi do rozliczenia
async function cancelCurrentAudit() {
  const a = currentAudit; if (!a || a.AuditStatus === "REJECTED") return;
  const label = (a.Title || "—") + " · " + (formatDate(a.AuditDateStart) || "bez daty");
  if (!confirm("Odwołać audyt?\n\n" + label + "\n\nStatus zmieni się na REJECTED, dzień zostanie zwolniony w kalendarzu, a zaproszenia w Outlooku odwołane. Audyt nie wejdzie do rozliczenia.")) return;
  const btn = document.getElementById("btn-cancel-audit"); btn.disabled = true;
  const prev = a.AuditStatus;
  try {
    await updateAudit(a.Id, { AuditStatus: "REJECTED" });
    a.AuditStatus = "REJECTED"; currentStatus = "REJECTED";
    document.querySelectorAll(".status-btn").forEach(b => b.classList.toggle("active", b.dataset.val === "REJECTED"));
    btn.classList.add("hidden");
    renderTable(); try { FinanceModule.render(); DashboardModule.render(); } catch {}
    showToast("🚫 Odwołano: " + (a.Title || ""), "success");
    await cancelIfRejected(a, prev);
  } catch (e) { showToast("Nie udało się odwołać: " + (e.message || e), "error"); }
  finally { btn.disabled = false; }
}

async function deleteCurrentAudit() {
  const a = currentAudit; if (!a) return;
  const label = (a.Title || "—") + (a.ProjectID ? " · PRJ " + a.ProjectID : "") + " · " + (formatDate(a.AuditDateStart) || "bez daty");
  if (!confirm("Usunąć wpis?\n\n" + label + "\n\nTej operacji nie da się cofnąć.")) return;
  const btn = document.getElementById("btn-delete-audit"); btn.disabled = true;
  try {
    await deleteAudit(a.Id);
    allAudits = allAudits.filter(x => x.Id !== a.Id);
    closeModal(); renderTable();
    showToast("🗑 Usunięto: " + (a.Title || ""), "success");
  } catch (e) { showToast("Nie udało się usunąć: " + (e.message || e), "error"); }
  finally { btn.disabled = false; }
}

// ── Ochrona przed utratą wpisanych danych przy zamykaniu okien formularzy ──
// Migawka wartości pól + stanów przycisków; różnica = niezapisane zmiany
function formSnapshot(rootId) {
  const root = document.getElementById(rootId); if (!root) return "";
  return JSON.stringify([...root.querySelectorAll("input, select, textarea")].map(el => el.type === "checkbox" ? el.checked : el.value));
}
const UNSAVED_Q = "Masz niezapisane zmiany. Zamknąć okno bez zapisu?";
let editSnapshot = null;
function editStateSnapshot() { return formSnapshot("modal-overlay") + "|" + [currentStatus, currentProforma, currentSettleStatus, currentSettleDate, currentPlanSent, currentPlanSentDate].join("|"); }
function requestCloseModal() {
  if (isEditMode && editSnapshot !== null && editStateSnapshot() !== editSnapshot && !confirm(UNSAVED_Q)) return;
  closeModal();
}

function closeModal() {
  editSnapshot = null;
  hide("modal-overlay");
  if (isEditMode) {
    isEditMode = false;
    document.getElementById("modal-overlay").classList.remove("edit-mode");
  }
  currentAudit = null;
  planAuditRequested = false; // reset flagi przy zamknięciu modalu (Anuluj / klik poza)
  renderDayBusy("e-daybusy", "");
}

async function saveChanges() {
  if (!currentAudit) return;
  const btn = document.getElementById("btn-save");
  btn.textContent = "Zapisywanie...";
  btn.disabled = true;
  try {
    const prevStatus = currentAudit.AuditStatus;
    const fields = { AuditStatus: currentStatus, Proforma: currentProforma };
    // Plan audytu (ręczne oznaczenie wysłania) — użyj wybranej daty, inaczej wyczyść
    fields.PlanSentDate = currentPlanSent
      ? safeDate(currentPlanSentDate || new Date().toISOString().substring(0,10))
      : null;
    // Raport wysłany do jednostki (puste = jeszcze nie) — tylko gdy nowsze kolumny istnieją
    if (!window.settleRateFieldMissing) {
      const rs = document.getElementById("report-sent-date").value;
      fields.ReportSentDate = rs ? safeDate(rs) : null;
    }
    // Status rozliczenia + data (gdy Rozliczony) — tylko gdy kolumny istnieją
    if (!window.settleFieldsMissing) {
      fields.SettleStatus = currentSettleStatus || "Nierozliczony";
      fields.SettleDate = currentSettleStatus === "Rozliczony"
        ? safeDate(currentSettleDate || new Date().toISOString().substring(0,10))
        : null;
    }

    if (isEditMode) {
      const dateVal = document.getElementById("e-date").value;
      const cuVal   = document.getElementById("e-cu").value;
      fields.Address       = document.getElementById("e-address").value.trim() || null;
      fields.City          = document.getElementById("e-city").value.trim()    || null;
      fields.PostalCode    = document.getElementById("e-postal").value.trim()  || null;
      fields.ClientEmail   = document.getElementById("e-email").value.trim()   || null;
      fields.Phone         = document.getElementById("e-phone").value.trim()   || null;
      fields.Mobile        = document.getElementById("e-mobile").value.trim()  || null;
      fields.AuditDateStart = dateVal ? safeDate(dateVal) : null;
      if (!window.settleRateFieldMissing) {
        const gv = id => document.getElementById(id).value.trim();
        fields.StartTime = gv("e-start") || null; fields.EndTime = gv("e-end") || null;
        const same = document.getElementById("e-site-same").checked;
        fields.SiteAddress = same ? null : (gv("e-site-address") || null);
        fields.SiteCity    = same ? null : (gv("e-site-city") || null);
        fields.SitePostal  = same ? null : (gv("e-site-postal") || null);
      }
      const daysVal = document.getElementById("e-days").value;
      fields.AuditDays     = daysVal !== "" ? parseFloat(daysVal) : null;
      { const ek = document.getElementById("e-kind"), et = document.getElementById("e-type");
        if (ek && et) fields.AuditType = ek.value === "Audyt" ? (et.value || null) : ek.value; }
      fields.AuditMode     = document.getElementById("e-mode").value || null;
      fields.CertBody      = document.getElementById("e-certbody").value || "CUC";
      fields.PlannedCUDate = cuVal ? safeDate(cuVal) : null;
      fields.Notes         = document.getElementById("e-notes").value.trim()   || null;
      // Rozliczenie — tylko gdy kolumny istnieją (inaczej PATCH by się wysypał)
      if (!window.settleFieldsMissing) {
        const gs  = id => (document.getElementById(id).value || "");
        const num = id => { const v = gs(id); if (v === "") return null; const n = parseFloat(v); return isNaN(n) ? null : n; };
        fields.SettleRoute    = gs("e-s-route").trim() || null;
        fields.SettleKm       = num("e-s-km");
        fields.SettleKmRate   = num("e-s-rate");
        fields.SettleHotel    = num("e-s-hotel");
        fields.SettleHighway  = num("e-s-highway");
        fields.SettleOther    = num("e-s-other");
        fields.SettleTickets  = num("e-s-tickets");
        fields.SettleFee      = num("e-s-fee");
        if (!window.settleRateFieldMissing) { fields.SettleDayRate = num("e-s-dayrate"); fields.SettleTravelDays = num("e-s-travel"); fields.SettleMonth = gs("e-s-month") || null; if (isEudrCU(Object.assign({}, currentAudit, { CertBody: fields.CertBody }))) fields.EudrRole = gs("e-eudr-role") || "Operator"; }
        fields.SettleFeeBasis = gs("e-s-basis").trim() || null;
        fields.SettleNote     = gs("e-s-note").trim() || null;
      }
      // Quarter i Year zawsze z daty CU (planowanie CUC), nie z daty audytu LF
      if (cuVal) {
        fields.Quarter = detectQuarter(cuVal);
        fields.Year    = detectYear(cuVal);
      }
    }

    const statusBefore = currentAudit.AuditStatus, dateBefore = originalAuditDate || "";
    await updateAudit(currentAudit.Id, fields);
    Object.assign(currentAudit, fields);
    renderTable();
    await cancelIfRejected(currentAudit, statusBefore);
    // Zmiana daty audytu → pytanie o przeniesienie wydarzenia w Outlooku (stare odwołujemy, nowe tworzymy, chyba że kliknięto „Zaplanuj audyt”)
    const dateAfter = currentAudit.AuditDateStart ? String(currentAudit.AuditDateStart).substring(0, 10) : "";
    const wasEditMode = document.getElementById("modal-overlay").classList.contains("edit-mode");
    if (wasEditMode && dateBefore && dateBefore !== dateAfter && statusBefore !== "REJECTED" && currentAudit.AuditStatus !== "REJECTED") {
      const q = dateAfter
        ? `Data audytu zmieniona z ${formatDate(dateBefore)} na ${formatDate(dateAfter)}.\n\nPrzenieść też wydarzenie w Outlooku? (stare zostanie odwołane${planAuditRequested ? "" : ", nowe zaproszenie wysłane"})`
        : `Data audytu usunięta (było ${formatDate(dateBefore)}).\n\nOdwołać wydarzenie w Outlooku?`;
      if (confirm(q)) {
        try {
          const n = await cancelAuditCalendarEvents(Object.assign({}, currentAudit, { AuditDateStart: dateBefore }));
          if (dateAfter && !planAuditRequested) { await createAuditCalendarEvents(currentAudit); showToast(`📅 Przeniesiono: odwołano ${n}, wysłano nowe zaproszenie na ${formatDate(dateAfter)}`, "success"); }
          else showToast(`📅 Odwołano ${n} ${n === 1 ? "wydarzenie" : "wydarzenia"} z ${formatDate(dateBefore)}`, "success");
        } catch (e) { showToast("⚠️ Zapisano, ale Outlook: " + String(e.message || e).substring(0, 80), "warn"); }
      }
    }

    // Ta sama data, ale zmieniona godzina albo miejsce audytu → pytanie o aktualizację wydarzenia w Outlooku
    if (wasEditMode && dateBefore && dateBefore === dateAfter && !planAuditRequested && planKeyOf(currentAudit) !== originalPlanKey
        && currentAudit.AuditStatus !== "REJECTED" && confirm("Zmieniono godzinę albo miejsce audytu.\n\nZaktualizować wydarzenie w Outlooku? (stare zostanie odwołane, nowe zaproszenie wysłane)")) {
      try { const n = await cancelAuditCalendarEvents(currentAudit); await createAuditCalendarEvents(currentAudit); showToast(`📅 Zaktualizowano wydarzenie w Outlooku (odwołano ${n}, wysłano nowe)`, "success"); }
      catch (e) { showToast("⚠️ Zapisano, ale Outlook: " + String(e.message || e).substring(0, 80), "warn"); }
    }

    // ── Integracja kalendarza: gdy użytkownik kliknął "Zaplanuj audyt" (niezależnie od statusu końcowego) ──
    if (planAuditRequested && currentAudit.AuditDateStart) {
      try {
        const calResult = await createAuditCalendarEvents(currentAudit);
        const link = calResult?.webLink;
        showToast("💾 Zapisano + 📅 Zaproszenie wysłane!" + (link ? " (sprawdź konsolę F12)" : ""), "success");
        if (link) console.log("[Calendar] Otwórz event:", link);
      } catch (calErr) {
        console.error("Błąd kalendarza:", calErr);
        showToast("💾 Zapisano. ⚠️ Błąd wysyłania zaproszenia: " + calErr.message.substring(0, 80), "warn");
      }
    } else {
      showToast("Zapisano pomyślnie", "success");
    }
    planAuditRequested = false; // zawsze resetuj flagę po zapisie

    closeModal();
  } catch (e) {
    showToast(`Błąd zapisu: ${e.message}`, "error");
  } finally {
    btn.textContent = "💾 Zapisz zmiany";
    btn.disabled = false;
  }
}

// ============================================================
// INTEGRACJA MICROSOFT CALENDAR (Graph API)
// ============================================================
// Odwołanie wydarzeń audytu w Outlooku (po zmianie statusu na REJECTED): szukamy w dniach audytu wydarzeń
// z tytułem zawierającym „Audyt” i nazwę klienta, usuwamy je — jako organizator wysyłamy odwołanie do office@.
async function cancelAuditCalendarEvents(audit) {
  if (!audit || !audit.AuditDateStart) return 0;
  const token = await getGraphToken();
  const dateStr = String(audit.AuditDateStart).substring(0, 10);
  const days = Math.max(1, Math.ceil(parseFloat(audit.AuditDays) || 1));
  const s = new Date(dateStr + "T00:00:00"), e = new Date(dateStr + "T00:00:00"); e.setDate(e.getDate() + days + 1);
  const url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${s.toISOString()}&endDateTime=${e.toISOString()}&$select=id,subject,isOrganizer&$top=100`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="Europe/Warsaw"' } });
  if (!r.ok) throw new Error(`Graph ${r.status}`);
  const title = String(audit.Title || "").trim().toLowerCase();
  const hits = ((await r.json()).value || []).filter(ev => { const sub = String(ev.subject || "").toLowerCase(); return title && sub.includes(title) && /audyt/.test(sub); });
  let n = 0;
  for (const ev of hits) {
    const d = await fetch(`https://graph.microsoft.com/v1.0/me/events/${ev.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (d.ok || d.status === 404) n++; else console.warn("[Calendar] nie usunięto", ev.subject, d.status);
  }
  try { SideCalModule.refresh(); } catch {}
  return n;
}
async function cancelIfRejected(audit, prevStatus) {
  if (audit.AuditStatus !== "REJECTED" || prevStatus === "REJECTED") return;
  try { const n = await cancelAuditCalendarEvents(audit); if (n) showToast(`📅 Odwołano ${n} ${n === 1 ? "wydarzenie" : "wydarzenia"} w Outlooku (${audit.Title || ""})`, "success"); }
  catch (e) { showToast("⚠️ Audyt odwołany, ale nie udało się usunąć wydarzenia z Outlooka: " + String(e.message || e).substring(0, 80), "warn"); }
}

async function createCalendarEvent(audit) {
  const token = await getGraphToken();
  const dateStr  = audit.AuditDateStart.substring(0, 10);
  const nextDate = new Date(dateStr + "T12:00:00");
  nextDate.setDate(nextDate.getDate() + 1);
  const nextStr  = nextDate.toISOString().substring(0, 10);

  const loc  = [audit.Address, audit.City, audit.PostalCode].filter(Boolean).join(", ");
  const subj = `🔍 Audyt ${audit.Program || ""}: ${audit.Title || ""}${audit.City ? " — " + audit.City : ""}`.trim();

  const body = [
    `PRJ: ${audit.ProjectID || "—"}`,
    `Program: ${audit.Program || "—"}`,
    `Typ: ${audit.AuditType || "—"}`,
    `Audytor: ${audit.AuditorName || "—"}`,
    `Adres: ${loc || "—"}`,
  ].join("\n");

  const event = {
    subject: subj,
    isAllDay: true,
    start: { dateTime: `${dateStr}T00:00:00`, timeZone: "Europe/Warsaw" },
    end:   { dateTime: `${nextStr}T00:00:00`,  timeZone: "Europe/Warsaw" },
    showAs: "busy",
    body:  { contentType: "text", content: body },
    categories: ["Audyt LFA CRM"],
  };

  const r = await fetch("https://graph.microsoft.com/v1.0/me/events", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
  });

  if (!r.ok) {
    const err = await r.text().catch(() => "");
    throw new Error(`Graph ${r.status}: ${err.substring(0, 150)}`);
  }
  return r.json();
}

// ============================================================
// ZAPLANUJ AUDYT — wysyłka do kalendarzy office@ + michal@
// Tworzy wydarzenie w kalendarzu Michała z office@ jako uczestnikiem
// (office@ otrzymuje e-mail z zaproszeniem do kalendarza)
// ============================================================
async function createAuditCalendarEvents(audit) {
  const token = await getGraphToken();
  if (!token) throw new Error("Brak tokenu Graph — zaloguj się ponownie");

  const dateStr  = audit.AuditDateStart.substring(0, 10);
  // Liczba dni audytu z pola AuditDays (ceil, min 1). Dla eventu całodniowego w Graph
  // pole end jest WYŁĄCZAJĄCE, więc N-dniowy audyt = start ... start+N.
  const days     = Math.max(1, Math.ceil(parseFloat(audit.AuditDays) || 1));
  const nextDate = new Date(dateStr + "T12:00:00");
  nextDate.setDate(nextDate.getDate() + days);
  const nextStr  = nextDate.toISOString().substring(0, 10); // dzień PO ostatnim dniu audytu (exclusive)
  // Ostatni dzień audytu (dla czytelnego zakresu w temacie/treści)
  const lastDate = new Date(dateStr + "T12:00:00");
  lastDate.setDate(lastDate.getDate() + days - 1);
  const lastStr  = lastDate.toISOString().substring(0, 10);

  const loc  = siteText(audit);   // miejsce audytu (albo adres rejestrowy, gdy to samo)
  const regAddr = [audit.Address, audit.City, audit.PostalCode].filter(Boolean).join(", ");
  const sp = siteParts(audit);
  const start = audit.StartTime || "", end = audit.EndTime || (start ? addHours(start, DEFAULT_AUDIT_HOURS) : "");
  const rangeLabel = (days > 1 ? `${formatDate(dateStr)}–${formatDate(lastStr)}` : formatDate(dateStr)) + (start ? `, ${start}–${end}` : "");
  // Tytuł: godziny na początku (widać je w widoku kalendarza), potem „Audyt LFA CRM” i program (Michał 2026-11-14)
  const subj = `📅 ${start ? start + "–" + end + " · " : ""}Audyt LFA CRM · ${audit.Program || ""}: ${audit.Title || ""}${sp[1] ? " — " + sp[1] : ""}${days > 1 ? ` (${days} dni)` : ""}`.replace(/\s+/g, " ").trim();
  const route = routeUrl(audit);

  const bodyText = [
    `Jednostka: ${certBodyOf(audit)}`,
    `PRJ: ${audit.ProjectID || "—"}`,
    `Program: ${audit.Program || "—"}`,
    `Typ: ${audit.AuditType || "—"}`,
    `Audytor: ${audit.AuditorName || "—"}`,
    `Termin: ${rangeLabel}${days > 1 ? ` (${days} dni)` : ""}`,
    `Miejsce audytu: ${loc || "—"}`,
    ...(hasSite(audit) && regAddr ? [`Adres rejestrowy: ${regAddr}`] : []),
    ``,
    `Zaplanowano przez LFA CRM System`,
  ].join("\n");
  // Treść HTML: te same linie + klikalny link do trasy (Mapy Google, nawigacja od bieżącego miejsca)
  const bodyHtml = bodyText.split("\n").map(l => escHtml(l)).join("<br>") +
    (route ? `<br><br><a href="${route}">🚗 Trasa do miejsca audytu</a>` : "");

  const event = {
    subject: subj,
    // Z godziną rozpoczęcia: wydarzenie od godziny startu pierwszego dnia do godziny końca ostatniego dnia; bez godziny: całodniowe jak dotąd
    isAllDay: !start,
    start: { dateTime: start ? `${dateStr}T${start}:00` : `${dateStr}T00:00:00`, timeZone: "Europe/Warsaw" },
    end:   { dateTime: start ? `${lastStr}T${end}:00` : `${nextStr}T00:00:00`, timeZone: "Europe/Warsaw" },
    showAs: "busy",
    location: loc ? { displayName: loc, address: { street: sp[0] || "", city: sp[1] || "", postalCode: sp[2] || "", countryOrRegion: "Polska" } } : undefined,
    body:  { contentType: "html", content: bodyHtml },
    categories: ["Audyt LFA CRM"],
    // Organizator (zalogowana skrzynka) ma wpis od razu; pozostałe skrzynki dostają zaproszenie, żeby kalendarze się blokowały.
    attendees: INVITE_ATTENDEES
      .filter(m => m.address.toLowerCase() !== organizerEmail().toLowerCase())
      .map(m => ({ emailAddress: { address: m.address, name: m.name }, type: "required" })),
  };

  console.log("[Calendar] Tworzę event:", subj, `${dateStr} → ${lastStr} (${days} dni, end exclusive ${nextStr})`);

  const r = await fetch("https://graph.microsoft.com/v1.0/me/events", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
  });

  const responseText = await r.text();
  console.log("[Calendar] Graph response status:", r.status);

  if (!r.ok) {
    console.error("[Calendar] Graph error body:", responseText);
    throw new Error(`Graph ${r.status}: ${responseText.substring(0, 200)}`);
  }

  let created;
  try { created = JSON.parse(responseText); } catch(e) { created = {}; }

  console.log("[Calendar] Event ID:", created.id);
  console.log("[Calendar] webLink:", created.webLink);
  console.log("[Calendar] organizer:", JSON.stringify(created.organizer));
  console.log("[Calendar] calendar:", JSON.stringify(created.calendar));

  return created;
}

// ============================================================
// IMPORT PLIKU EXCEL (CUC)
// ============================================================
function setupImport() {
  document.getElementById("btn-import").onclick = openImportModal;
  document.getElementById("import-close").onclick = closeImport;
  document.getElementById("import-overlay").onclick = e => {
    if (e.target === document.getElementById("import-overlay")) closeImport();
  };

  const fileInput = document.getElementById("import-file");
  fileInput.onchange = e => handleFile(e.target.files[0]);

  const dropZone = document.getElementById("drop-zone");
  dropZone.ondragover = e => { e.preventDefault(); dropZone.classList.add("drag-over"); };
  dropZone.ondragleave = () => dropZone.classList.remove("drag-over");
  dropZone.ondrop = e => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  };

  document.getElementById("btn-do-import").onclick = startImport;
}

function openImportModal() {
  resetImport();
  show("import-overlay");
}

function closeImport() {
  hide("import-overlay");
}

function resetImport() {
  importParsed = [];
  show("import-stage-1");
  hide("import-stage-2");
  hide("import-stage-3");
  hide("import-stage-4");
  document.getElementById("import-file").value = "";
}

function handleFile(file) {
  if (!file) return;
  if (!file.name.match(/\.xlsx?$/i)) {
    showToast("Wybierz plik .xlsx lub .xls", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = new Uint8Array(e.target.result);
      const wb = XLSX.read(data, { type: "array", cellDates: true });

      const sheetName = wb.SheetNames.find(n => n.toLowerCase() === "worksheet") || wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { raw: false, defval: "" });

      if (!rows.length) {
        showToast("Plik jest pusty lub nie zawiera danych", "error");
        return;
      }

      importParsed = parseImportRows(rows, file.name.replace(/\.xlsx?$/i, ""));
      showImportPreview(file.name);
    } catch(err) {
      showToast(`Błąd parsowania: ${err.message}`, "error");
    }
  };
  reader.readAsArrayBuffer(file);
}

function parseImportRows(rows, filename) {
  const records = [];
  rows.forEach(row => {
    const prj = parseFloat(row["Project_ID"] || row["ProjectID"] || row["PRJ"] || "");
    if (isNaN(prj)) return;

    const days  = parseFloat(row["Insp. Days"] || row["Days"] || row["DAYS"] || "");
    // Data CU = data planowana przez CUC (z pliku Excel)
    const cuDate = row["Pl. St. Dt."] || row["AuditDateStart"] || row["AUDDATE"] || "";

    records.push({
      Title:          safeStr(row["Project"] || row["Name"] || row["NAME"] || row["Title"]),
      ProjectID:      Math.round(prj),
      CertBody:       "CUC", // import zawsze z CUC (SGS dodawane ręcznie)
      Program:        normProgram(row["SPG. Name"] || row["Program"] || row["PROGRAM"]),
      AuditType:      normAuditType(row["Insp. Type"] || row["AuditType"] || row["TYPE"]),
      Standard:       safeStr(row["Insp. Module"] || row["Standard"] || row["STANDARD"]),
      // AuditDateStart = Data audytu LF — nigdy nie wypełniamy z importu, ustawia Michał ręcznie
      AuditDateStart: null,
      AuditDateEnd:   null,
      // PlannedCUDate = Data CU — data z pliku CUC
      PlannedCUDate:  safeDate(cuDate),
      AuditDays:      isNaN(days) ? null : days,
      AuditMode:      detectMode(days),
      AuditStatus:    "PLANNED",
      Proforma:       "Brak",
      City:           safeStr(row["City"] || row["CITY"]),
      PostalCode:     safeStr(row["PostalCode"] || row["POSTCODE"]),
      Address:        safeStr(row["Address"] || row["ADDRESS"]),
      Phone:          safeStr(row["Telephone"] || row["Phone"] || row["PHONE"]),
      Mobile:         safeStr(row["Mobile"] || row["MOBILE"]),
      ClientEmail:    safeStr(row["EMail"] || row["Email"] || row["EMAIL"]),
      Notes:          safeStr(row["UWAGI"] || row["Notes"] || row["NOTES"]),
      // Kwartał i rok z daty CUC (bo to jest planowanie)
      Quarter:        detectQuarter(cuDate),
      Year:           detectYear(cuDate),
      AuditorName:    normAuditor(row["Lead auditor"] || row["Auditor"] || row["AUDITOR"]),
      // Ważność certyfikatu klienta z planu CU → lista Certificates (nie zapisuje się w audycie)
      CertValidTo:    safeDate(row["Certificate ValidTillOrPerDate"] || ""),
      ImportFile:     filename,
      CreatedFrom:    "WebImport",
    });
  });
  return mergeCombinedRecords(records);
}

// Plan CU podaje audyt łączony FSC+PEFC jako dwa wiersze (ten sam PRJ, ta sama data) → jeden wpis „FSC CoC + PEFC CoC”,
// dni liczone raz, stawka łączona (Michał 2026-10-07)
function mergeCombinedRecords(records) {
  const groups = new Map();
  records.forEach(r => { const k = `${r.CertBody}_${r.ProjectID}_${String(r.PlannedCUDate || "").substring(0, 10)}`; (groups.get(k) || groups.set(k, []).get(k)).push(r); });
  const out = [];
  groups.forEach(g => {
    const fsc = g.find(r => normProgramKey(r.Program) === "FSC"), pefc = g.find(r => normProgramKey(r.Program) === "PEFC");
    if (g.length >= 2 && fsc && pefc) {
      const m = Object.assign({}, fsc, { Program: COMBINED_PROGRAM,
        Standard: [fsc.Standard, pefc.Standard].filter(Boolean).join(" / ") || null,
        AuditDays: Math.max(fsc.AuditDays || 0, pefc.AuditDays || 0) || fsc.AuditDays,
        Notes: [fsc.Notes, pefc.Notes].filter(Boolean).join("\n") || null });
      out.push(m); g.filter(r => r !== fsc && r !== pefc).forEach(r => out.push(r));
    } else g.forEach(r => out.push(r));
  });
  return out;
}

// Recertyfikacja co roku ma ten sam PRJ → klucz dopasowania importu MUSI zawierać rok cyklu,
// inaczej plan na nowy rok nadpisuje datę CU zeszłorocznego audytu (Michał 2026-11-02)
function cucYearOf(r) { return String(r.Year || String(r.PlannedCUDate || "").substring(0, 4) || ""); }
function cucMatchKey(r) { return `${certBodyOf(r)}_${parseInt(r.ProjectID)}_${cucYearOf(r)}_${r.Program || ""}`; }
const DAY_MS = 86400000;
// Wpis nadpisany starym błędem importu: data audytu LF dużo wcześniej niż data CU (inny cykl) → nie dopasowuj go do nowego planu
function isStaleCycle(a) {
  if (!a.AuditDateStart || !a.PlannedCUDate) return false;
  return new Date(a.PlannedCUDate) - new Date(a.AuditDateStart) > 180 * DAY_MS;
}

// Znajdź istniejące importowane rekordy które są "poprzednią wersją" nowego pliku.
// Strategia: nakładanie się ProjectID — jeśli >30% ProjectID z nowego pliku istnieje
// w bazie jako importowane, to traktujemy je jako poprzednią wersję tego samego planu.
// Tylko rekordy z tych samych lat co nowy plik: plan na nowy rok nie jest re-importem zeszłorocznego.
function findPreviousImportBatch() {
  const newPrjSet = new Set(importParsed.map(r => parseInt(r.ProjectID)));
  const newYears = new Set(importParsed.map(cucYearOf));

  // Wszystkie importowane rekordy (mają ImportFile) z lat obecnych w nowym pliku
  const allImported = allAudits.filter(a => a.ImportFile && newYears.has(cucYearOf(a)) && !isStaleCycle(a));

  if (!allImported.length || !newPrjSet.size) return [];

  // Grupuj istniejące rekordy wg ImportFile
  const byFile = {};
  allImported.forEach(a => {
    const f = a.ImportFile;
    if (!byFile[f]) byFile[f] = [];
    byFile[f].push(a);
  });

  // Znajdź pliki z największym nakładaniem się na nowy plik
  let bestFile = null, bestOverlap = 0, bestCount = 0;
  Object.entries(byFile).forEach(([file, recs]) => {
    const overlap = recs.filter(r => newPrjSet.has(parseInt(r.ProjectID))).length;
    const overlapPct = overlap / newPrjSet.size;
    if (overlapPct > bestOverlap || (overlapPct === bestOverlap && recs.length > bestCount)) {
      bestOverlap = overlapPct;
      bestCount = recs.length;
      bestFile = file;
    }
  });

  console.log("[ReImport] Poprzedni plik:", bestFile, "nakładanie:", Math.round(bestOverlap*100) + "%");

  // Minimalny próg: co najmniej 3 wspólne rekordy LUB >20% nakładania
  if (bestFile && (bestOverlap > 0.2 || (bestOverlap > 0 && byFile[bestFile].length >= 3))) {
    return byFile[bestFile];
  }
  return [];
}

// Oblicz diff między istniejącymi rekordami importowanymi a nowym plikiem.
// Kandydaci do usunięcia MUSZĄ mieć ten sam Program co dominujący program w nowym pliku.
function computeReimportDiff(existingImported) {
  // Dominujący program w nowym pliku (np. "FSC CoC")
  const programCounts = {};
  importParsed.forEach(r => { programCounts[r.Program||""] = (programCounts[r.Program||""] || 0) + 1; });
  const dominantProgram = Object.entries(programCounts).sort((a,b) => b[1]-a[1])[0]?.[0] || "";

  const newKeys = new Set(importParsed.map(cucMatchKey));
  const existingKeys = new Set(allAudits.filter(a => !isStaleCycle(a)).map(cucMatchKey));

  const toDelete = [];
  const protected_ = [];

  existingImported.forEach(ex => {
    if (newKeys.has(cucMatchKey(ex))) return; // istnieje w nowym pliku — pomiń

    // Tylko rekordy z tego samego Programu co nowy plik
    if (dominantProgram && ex.Program !== dominantProgram) return;

    const hasManualData = ex.AuditDateStart || (ex.AuditStatus && ex.AuditStatus !== "PLANNED");
    if (hasManualData) {
      protected_.push(ex);
    } else {
      toDelete.push(ex);
    }
  });

  const toAdd = importParsed.filter(r => !existingKeys.has(cucMatchKey(r)));

  console.log("[ReImport] dominantProgram:", dominantProgram,
    "toDelete:", toDelete.map(x=>x.Title),
    "toAdd:", toAdd.map(x=>x.Title));

  return { toDelete, protected_, toAdd };
}

let reimportDiff = null;

function showImportPreview(filename) {
  hide("import-stage-1");
  show("import-stage-2");
  reimportDiff = null;

  const byAuditor = {};
  importParsed.forEach(r => {
    const name = r.AuditorName || "NIEZNANY";
    byAuditor[name] = (byAuditor[name] || 0) + 1;
  });

  const chips = Object.entries(byAuditor)
    .sort((a,b) => b[1]-a[1])
    .map(([name, cnt]) =>
      '<span class="auditor-chip ' + (name === MY_AUDITOR ? 'my-chip' : '') + '">' +
      (name === MY_AUDITOR ? '★ ' : '') + escHtml(name) + ': <strong>' + cnt + '</strong></span>'
    ).join("");
  document.getElementById("import-auditors").innerHTML = chips;

  let infoHtml = '<p>📄 <strong>' + escHtml(filename) + '</strong> — znaleziono <strong>' + importParsed.length + '</strong> rekordów</p>';

  // Wykryj poprzednią wersję przez nakładanie ProjectID (niezależnie od Quarter/Year)
  const prevBatch = findPreviousImportBatch();

  if (prevBatch.length > 0) {
    const diff = computeReimportDiff(prevBatch);
    reimportDiff = diff;
    const deleteCount = diff.toDelete.length;
    const protectCount = diff.protected_.length;
    const addCount = diff.toAdd.length;
    const skipCount = importParsed.length - addCount;
    const prevFile = prevBatch[0] && prevBatch[0].ImportFile ? prevBatch[0].ImportFile : "poprzedni import";

    infoHtml += '<div class="import-reimport-info">' +
      '<div class="reimport-title">🔄 Re-import — poprzednia wersja: <em>' + escHtml(prevFile) + '</em></div>' +
      '<div class="reimport-stats">' +
        '<span class="reimport-stat add">➕ Nowe: <strong>' + addCount + '</strong></span>' +
        '<span class="reimport-stat skip">⏭ Bez zmian: <strong>' + skipCount + '</strong></span>' +
        (deleteCount ? '<span class="reimport-stat delete">🗑️ Do usunięcia: <strong>' + deleteCount + '</strong></span>' : '') +
        (protectCount ? '<span class="reimport-stat protect">🔒 Chronione: <strong>' + protectCount + '</strong></span>' : '') +
      '</div>' +
      (deleteCount ? '<div class="reimport-delete-list"><strong>Zostaną usunięte (PLANNED, brak daty LF):</strong> ' +
        diff.toDelete.map(ex => escHtml(ex.Title || ('PRJ '+ex.ProjectID))).join(', ') +
      '</div>' : '') +
      (protectCount ? '<div class="reimport-protect-note">⚠️ Zniknęły z pliku ale mają dane ręczne — sprawdź: ' +
        diff.protected_.map(ex => escHtml(ex.Title || ('PRJ '+ex.ProjectID))).join(', ') +
      '</div>' : '') +
    '</div>';

    document.getElementById("import-count").textContent =
      (addCount ? '+' + addCount + ' nowych' : '') +
      (deleteCount ? (addCount ? ', ' : '') + '−' + deleteCount + ' usuniętych' : '') ||
      importParsed.length;

    // Pokaż checkbox potwierdzenia gdy są rekordy do usunięcia
    window._reimportHasDeletes = deleteCount > 0;
    const wrap = document.getElementById("reimport-confirm-wrap");
    const btn = document.getElementById("btn-do-import");
    const check = document.getElementById("reimport-confirm-check");
    if (deleteCount > 0) {
      document.getElementById("reimport-confirm-count").textContent = deleteCount;
      wrap.classList.remove("hidden");
      check.checked = false;
      btn.disabled = true; // wymaga świadomego potwierdzenia
    } else {
      wrap.classList.add("hidden");
      btn.disabled = false;
    }
  } else {
    document.getElementById("import-count").textContent = importParsed.length;
    document.getElementById("reimport-confirm-wrap").classList.add("hidden");
    document.getElementById("btn-do-import").disabled = false;
    window._reimportHasDeletes = false;
  }

  document.getElementById("import-info").innerHTML = infoHtml;

  const tbody = document.getElementById("import-preview-tbody");
  tbody.innerHTML = importParsed.slice(0, 20).map(r =>
    '<tr>' +
      '<td title="' + escHtml(r.Title) + '">' + escHtml(r.Title || '—') + '</td>' +
      '<td>' + programBadge(r.Program) + '</td>' +
      '<td>' + (r.AuditType ? shortType(r.AuditType) : '—') + '</td>' +
      '<td>' + (r.PlannedCUDate ? r.PlannedCUDate.substring(0,10) : '—') + '</td>' +
      '<td>' + escHtml(r.City || '—') + '</td>' +
      '<td>' + escHtml(r.AuditorName || '—') + '</td>' +
    '</tr>'
  ).join("");

  if (importParsed.length > 20) {
    tbody.innerHTML += '<tr><td colspan="6" style="text-align:center;color:var(--text2);padding:8px">… i ' + (importParsed.length - 20) + ' więcej</td></tr>';
  }
}

// Pola CUC które mogą się zmienić między wersjami planu — aktualizujemy przy re-imporcie.
// NIE aktualizujemy: AuditStatus, AuditDateStart, AuditDateEnd, Proforma, Notes (ręczne).
function buildCucFields(rec) {
  return {
    Title:         rec.Title,
    AuditType:     rec.AuditType,
    Standard:      rec.Standard,
    PlannedCUDate: rec.PlannedCUDate,
    AuditDays:     rec.AuditDays,
    AuditMode:     rec.AuditMode,
    City:          rec.City,
    PostalCode:    rec.PostalCode,
    Address:       rec.Address,
    Phone:         rec.Phone,
    Mobile:        rec.Mobile,
    ClientEmail:   rec.ClientEmail,
    Quarter:       rec.Quarter,
    Year:          rec.Year,
    AuditorName:   rec.AuditorName,
    ImportFile:    rec.ImportFile,
  };
}

// ── Naprawa wpisów nadpisanych starym błędem re-importu (plan nowego roku nadpisał zeszłoroczny audyt) ──
// Z konsoli: await CucRepair.find()  → tabela kandydatów; await CucRepair.apply() → przywraca wpisy z auto = true.
// Przywraca z historii wersji SharePoint tylko pola CUC, które od nadpisania nikt nie zmienił ręcznie.
const CucRepair = (() => {
  const CUC_FIELDS = Object.keys(buildCucFields({}));
  const norm = v => (v === null || v === undefined) ? "" : String(v).substring(0, 10);
  const day = v => v ? new Date(v).getTime() : NaN;
  let last = [];

  async function find() {
    const all = await fetchAllAudits();
    const cands = all.filter(a => a.ImportFile && a.PlannedCUDate && a.AuditDateStart);
    last = [];
    for (let n = 0; n < cands.length; n++) {
      const a = cands[n];
      if (n % 25 === 0) console.log(`[CucRepair] ${n}/${cands.length}`);
      const vs = await fetchAuditVersions(a.Id);
      // Pierwsza (najstarsza) wersja, w której data CU przestała pasować do daty LF — poprzednia mogła nie mieć daty CU wcale
      let bad = null, before = null;
      for (let i = vs.length - 2; i >= 0; i--) {
        if (isStaleCycle(vs[i]) && !isStaleCycle(vs[i + 1])) { bad = vs[i]; before = vs[i + 1]; break; }
      }
      if (!bad) continue;
      const restore = {};
      CUC_FIELDS.forEach(f => { if (norm(a[f]) === norm(bad[f]) && norm(bad[f]) !== norm(before[f])) restore[f] = before[f] === undefined ? null : before[f]; });
      // Automatycznie tylko gdy wpis nadal jest zeszłorocznym audytem (LF w starym cyklu); przeplanowane na nowy rok → do decyzji
      const auto = isStaleCycle(a) && "PlannedCUDate" in restore;
      last.push({ Id: a.Id, Title: a.Title, PRJ: a.ProjectID, Program: a.Program, Status: a.AuditStatus,
        LF: norm(a.AuditDateStart), CU_teraz: norm(a.PlannedCUDate), CU_przed: norm(before.PlannedCUDate),
        wersja: bad.VersionLabel, auto, restore });
    }
    console.table(last.map(r => Object.assign({}, r, { restore: Object.keys(r.restore).join(",") })));
    return last;
  }

  async function apply(list) {
    const todo = (list || last).filter(r => r.auto);
    let ok = 0;
    for (const r of todo) {
      try { await updateAudit(r.Id, r.restore); ok++; }
      catch (e) { console.error("[CucRepair]", r.Id, r.Title, e.message); }
    }
    allAudits = await fetchAllAudits();
    renderTable();
    console.log(`[CucRepair] przywrócono ${ok}/${todo.length}`);
    return ok;
  }

  return { find, apply, get last() { return last; } };
})();
window.CucRepair = CucRepair;

async function startImport() {
  if (!importParsed.length) return;
  hide("import-stage-2");
  show("import-stage-3");
  document.getElementById("btn-do-import").disabled = true;

  const isReimport = !!(reimportDiff);
  const savedDiff = reimportDiff; // zachowaj przed null-owaniem

  try {
    // Zbuduj mapę istniejących rekordów: klucz jednostka_PRJ_rok_program → rekord
    // (używamy allAudits bo mamy pełne dane z ostatniego fetchAllAudits)
    const existingMap = new Map();
    allAudits.forEach(a => { if (!isStaleCycle(a)) existingMap.set(cucMatchKey(a), a); });

    let imported = 0, updated = 0, skipped = 0, deleted = 0, errors = 0;
    let firstError = "";
    const total = importParsed.length;

    // ── Faza 1: usuń osierocone (tylko gdy checkbox potwierdzony) ──
    if (savedDiff && savedDiff.toDelete.length > 0) {
      const toDelete = savedDiff.toDelete;
      for (let i = 0; i < toDelete.length; i++) {
        document.getElementById("import-progress-text").textContent =
          "Usuwanie osieroconych " + (i+1) + "/" + toDelete.length + " — " + (toDelete[i].Title || "");
        document.getElementById("progress-fill").style.width =
          Math.round(((i+1) / toDelete.length) * 20) + "%";
        try {
          await deleteAudit(toDelete[i].Id);
          deleted++;
        } catch(err) {
          errors++;
          if (!firstError) firstError = err.message;
          console.error("Delete error:", toDelete[i].Title, err.message);
        }
      }
    }

    // ── Faza 2: aktualizuj istniejące (re-import) lub dodaj nowe ──
    for (let i = 0; i < total; i++) {
      const rec = importParsed[i];
      const pct = 20 + Math.round(((i + 1) / total) * 80);
      document.getElementById("progress-fill").style.width = pct + "%";
      document.getElementById("import-progress-text").textContent =
        (isReimport ? "Aktualizowanie " : "Importowanie ") + (i+1) + "/" + total + " — " + (rec.Title || "");

      const existing = existingMap.get(cucMatchKey(rec));

      if (existing) {
        if (isReimport) {
          // Re-import: aktualizuj pola CUC, zachowaj pola ręczne
          try {
            await updateAudit(existing.Id, buildCucFields(rec));
            updated++;
          } catch(err) {
            errors++;
            if (!firstError) firstError = err.message;
            console.error("Update error:", rec.Title, err.message);
          }
        } else {
          skipped++; // normalny import — pomiń duplikat
        }
        continue;
      }

      // Nowy rekord — dodaj
      const spFields = Object.assign(buildCucFields(rec), {
        ProjectID:      rec.ProjectID,
        Program:        rec.Program,
        AuditDateStart: null,
        AuditDateEnd:   null,
        AuditStatus:    "PLANNED",
        Proforma:       "Brak",
      });

      try {
        await addAudit(spFields);
        imported++;
      } catch(err) {
        errors++;
        if (!firstError) firstError = err.message;
        console.error("Import error:", rec.Title, err.message);
      }
    }

    allAudits = await fetchAllAudits();
    reimportDiff = null;
    let certRes = null;
    try { certRes = await CertModule.upsertFromPlan(importParsed, "Plan CU"); } catch (e) { console.warn("[Cert] import planu:", e.message); }

    hide("import-stage-3");
    show("import-stage-4");

    document.getElementById("import-results").innerHTML =
      '<div class="import-result-box">' +
        (imported > 0 ? '<div class="result-item success">✅ Dodano nowe: <strong>' + imported + '</strong></div>' : '') +
        (updated > 0  ? '<div class="result-item success">🔄 Zaktualizowano (audytor, data CU, miasto…): <strong>' + updated + '</strong></div>' : '') +
        (deleted > 0  ? '<div class="result-item delete">🗑️ Usunięto osierocone: <strong>' + deleted + '</strong></div>' : '') +
        (skipped > 0  ? '<div class="result-item skip">⏭ Pominięto (duplikaty): <strong>' + skipped + '</strong></div>' : '') +
        (certRes && (certRes.added || certRes.updated) ? '<div class="result-item success">📜 Certyfikaty: nowe ' + certRes.added + ', zaktualizowana ważność ' + certRes.updated + '</div>' : '') +
        (errors > 0   ? '<div class="result-item error">❌ Błędy: <strong>' + errors + '</strong>' + (firstError ? '<br><small>' + escHtml(firstError.substring(0,200)) + '</small>' : '') + '</div>' : '') +
      '</div>';

    renderTable();
    renderAuditorsTable();
    showToast(
      isReimport
        ? "Re-import: +" + imported + " nowych, ✏️ " + updated + " zaktualizowanych" + (deleted ? ", −" + deleted + " usuniętych" : "")
        : "Import: +" + imported + " audytów",
      imported > 0 || updated > 0 || deleted > 0 ? "success" : "info"
    );

  } catch(e) {
    showToast("Błąd importu: " + e.message, "error");
    hide("import-stage-3");
    show("import-stage-2");
  } finally {
    document.getElementById("btn-do-import").disabled = false;
  }
}

// ============================================================
// WCZYTANIE PLANU AUDYTU (PDF) → formularz edycji (Michał 2026-11-14)
// Odczyt lokalny (plan.js + pdf.js). Wynik do potwierdzenia, wstawiany do pól; zapis dopiero „Zapisz zmiany”.
// ============================================================
let planRead = null;
function setupPlanReader() {
  const btn = document.getElementById("btn-read-plan"), inp = document.getElementById("plan-file");
  btn.onclick = () => { inp.value = ""; inp.click(); };
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f || !currentAudit) return;
    btn.disabled = true; const old = btn.textContent; btn.textContent = "Czytam plan…";
    try { const text = await PlanReader.pdfText(await f.arrayBuffer()); showPlanRead(PlanReader.parse(text, f.name), f.name); }
    catch (e) { showToast("Nie udało się odczytać PDF: " + String(e.message || e).substring(0, 90), "error"); }
    finally { btn.disabled = false; btn.textContent = old; }
  };
  const close = () => hide("plan-read-overlay");
  document.getElementById("pr-close").onclick = close; document.getElementById("pr-cancel").onclick = close;
  document.getElementById("pr-apply").onclick = applyPlanRead;
}
function showPlanRead(r, fileName) {
  planRead = r; const a = currentAudit || {};
  const prj = String(a.ProjectID || "").replace(/\D/g, ""), notes = String(a.Notes || "");
  const idOk = !r.id ? null : (/^\d+$/.test(r.id) ? (prj ? prj === r.id : null) : notes.includes(r.id));
  const norm = s => String(s || "").toLowerCase().replace(/[^a-ząęółśżźćń0-9]/g, "");
  const regAudit = norm([a.Address, a.City].join(" ")), siteNorm = r.site ? norm(r.site.street + r.site.city) : "";
  const siteDiffers = !!r.site && !(regAudit.includes(norm(r.site.street)) && regAudit.includes(norm(r.site.city)));
  const warn = idOk === false ? `<div class="pr-warn">⚠ Numer w planie (${escHtml(r.id)}) nie zgadza się z tym audytem${prj ? " (PRJ " + escHtml(prj) + ")" : ""}. Sprawdź, czy to właściwy plik.</div>` : "";
  document.getElementById("pr-info").innerHTML =
    `<div><b>${escHtml(fileName)}</b></div><div class="pr-sub">Szablon: ${escHtml(r.tpl)}${r.id ? " · nr: " + escHtml(r.id) + (idOk ? " ✓ pasuje do audytu" : "") : ""}${r.name ? " · " + escHtml(r.name) : ""}</div>` + warn +
    (r.tpl === "nierozpoznany" ? `<div class="pr-warn">⚠ Nie rozpoznałem szablonu planu. Sprawdź odczytane wartości.</div>` : "");
  const row = (key, label, val, note, on = true) => `<label class="pr-row"><input type="checkbox" data-k="${key}" ${val && on ? "checked" : ""} ${val ? "" : "disabled"}><span class="pr-label">${label}</span><span class="pr-val">${val ? escHtml(val) : "nie znaleziono"}${note ? `<small>${escHtml(note)}</small>` : ""}</span></label>`;
  document.getElementById("pr-fields").innerHTML =
    row("date", "Data audytu", r.date ? formatDate(r.date) : "", a.AuditDateStart && String(a.AuditDateStart).slice(0, 10) !== r.date ? "teraz: " + formatDate(a.AuditDateStart) : "") +
    row("start", "Godzina rozpoczęcia", r.start, "") +
    row("end", "Godzina zakończenia", r.end, r.notes.join("; ")) +
    row("site", "Miejsce audytu", r.siteText, r.site ? (siteDiffers ? "inne niż adres rejestrowy w aplikacji" : "takie samo jak adres rejestrowy") : "");
  planRead.siteDiffers = siteDiffers;
  show("plan-read-overlay");
}
function applyPlanRead() {
  const r = planRead; if (!r) return;
  const on = k => { const c = document.querySelector(`#pr-fields input[data-k="${k}"]`); return c && c.checked; };
  const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  if (on("date") && r.date) set("e-date", r.date);
  if (on("start") && r.start) set("e-start", r.start);
  if (on("end") && r.end) set("e-end", r.end);
  if (on("site") && r.site) {
    const same = document.getElementById("e-site-same");
    if (r.siteDiffers) { same.checked = false; document.getElementById("e-site-fields").classList.remove("hidden");
      set("e-site-address", r.site.street); set("e-site-city", r.site.city); set("e-site-postal", r.site.postal); }
    else { same.checked = true; document.getElementById("e-site-fields").classList.add("hidden"); }
  }
  hide("plan-read-overlay");
  showToast("Wstawiono dane z planu. Sprawdź i kliknij „Zapisz zmiany”.", "success");
}

// ============================================================
// DODAJ NIEPLANOWANY AUDYT
// ============================================================
// Esc zamyka okno formularza (z pytaniem o niezapisane zmiany); nie gdy otwarta lista podpowiedzi firmy
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const ac = document.getElementById("autocomplete-list");
  if (ac && !ac.classList.contains("hidden")) return;
  const vis = id => { const el = document.getElementById(id); return el && !el.classList.contains("hidden"); };
  if (vis("add-audit-overlay")) requestCloseAddAudit();
  else if (vis("modal-overlay")) requestCloseModal();
});

function setupAddAudit() {
  document.getElementById("btn-add-audit").onclick = openAddAuditModal;
  document.getElementById("add-audit-close").onclick = requestCloseAddAudit;
  // Klik w tło NIE zamyka formularza (gubił wpisane dane); zamykanie: ✕ albo Esc, z pytaniem gdy coś wpisano (Michał 2026-11-05)
  document.getElementById("btn-save-new-audit").onclick = saveNewAudit;

  document.getElementById("new-date").addEventListener("change", e => {
    const val = e.target.value;
    if (val) {
      document.getElementById("new-quarter").value = detectQuarter(val);
      document.getElementById("new-year").value = detectYear(val);
    }
    updateCustodyWarning(val);
    renderDayBusy("new-daybusy", val);
  });

  document.getElementById("new-certbody").addEventListener("change", updateProjectIdLabel);
  // Wybór podmiotu EUDR widoczny tylko dla EUDR u Control Union (różne stawki)
  const syncEudrRow = () => document.getElementById("new-eudr-row").classList.toggle("hidden", !(document.getElementById("new-program").value === "EUDR" && (document.getElementById("new-certbody").value || "CUC") === "CUC"));
  document.getElementById("new-certbody").addEventListener("change", syncEudrRow);
  document.getElementById("new-program").addEventListener("change", syncEudrRow);

  document.getElementById("new-days").addEventListener("change", e => {
    const days = parseFloat(e.target.value);
    document.getElementById("new-mode").value = (!isNaN(days) && days <= 0.25) ? "Online" : "On-site";
  });

  setupFirmaAutocomplete();
}

// Etykieta pola numeru: CUC → „Nr PRJ", SGS → „Nr klienta"
function updateProjectIdLabel() {
  const lbl = document.getElementById("new-projectid-label");
  const inp = document.getElementById("new-projectid");
  if (!lbl) return;
  const body = document.getElementById("new-certbody")?.value || "CUC";
  if (body === "SGS") { lbl.textContent = "Nr klienta (SGS)"; if (inp) inp.placeholder = "nr klienta SGS"; }
  else if (body === "LF") { lbl.textContent = "Nr zlecenia (LogisticFit)"; if (inp) inp.placeholder = "opcjonalnie"; }
  else { lbl.textContent = "Nr PRJ (CUC)"; if (inp) inp.placeholder = "np. 884179"; }
}

// Ostrzeżenie (miękkie) o kolizji z opieką nad Szymonem przy wyborze daty audytu
function updateCustodyWarning(dateVal) {
  const box = document.getElementById("new-date-warning");
  if (!box) return;
  let info = null;
  try { if (dateVal && window.OpiekaModule && window.OpiekaModule.dayInfo) info = window.OpiekaModule.dayInfo(dateVal); } catch {}
  if (info && info.father) {
    box.innerHTML = `👨‍👦 <strong>Tego dnia masz opiekę nad Szymonem</strong> (${info.reason}). Sprawdź dostępność lub zaplanuj online.`;
    box.classList.remove("hidden");
  } else {
    box.innerHTML = "";
    box.classList.add("hidden");
  }
  setDateCustodyIcon("new-date-icon", dateVal, MY_AUDITOR);
}

// ============================================================
// AUTOCOMPLETE — pole Firma
// ============================================================
function setupFirmaAutocomplete() {
  const input = document.getElementById("new-title");
  const list  = document.getElementById("autocomplete-list");
  let activeIdx = -1;

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    list.innerHTML = "";
    activeIdx = -1;

    if (q.length < 3) { list.classList.add("hidden"); return; }

    // Unikalne firmy z bazy posortowane alfabetycznie
    const names = [...new Set(allAudits.map(a => a.Title).filter(Boolean))]
      .filter(n => n.toLowerCase().includes(q))
      .sort((a, b) => {
        // Firmy zaczynające się od zapytania na górze
        const aStart = a.toLowerCase().startsWith(q);
        const bStart = b.toLowerCase().startsWith(q);
        if (aStart && !bStart) return -1;
        if (!aStart && bStart) return 1;
        return a.localeCompare(b, "pl");
      })
      .slice(0, 10);

    if (!names.length) { list.classList.add("hidden"); return; }

    names.forEach((name, i) => {
      const li = document.createElement("li");
      // Podświetl pasujący fragment
      const idx = name.toLowerCase().indexOf(q);
      li.innerHTML = name.substring(0, idx)
        + `<strong>${name.substring(idx, idx + q.length)}</strong>`
        + name.substring(idx + q.length);
      li.addEventListener("mousedown", e => {
        e.preventDefault();
        selectFirma(name);
      });
      list.appendChild(li);
    });

    list.classList.remove("hidden");
  });

  // Nawigacja strzałkami + Enter
  input.addEventListener("keydown", e => {
    const items = list.querySelectorAll("li");
    if (!items.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIdx = Math.min(activeIdx + 1, items.length - 1);
      items.forEach((li, i) => li.classList.toggle("active", i === activeIdx));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIdx = Math.max(activeIdx - 1, 0);
      items.forEach((li, i) => li.classList.toggle("active", i === activeIdx));
    } else if (e.key === "Enter" && activeIdx >= 0) {
      e.preventDefault();
      selectFirma(items[activeIdx].textContent);
    } else if (e.key === "Escape") {
      e.preventDefault();   // pierwszy Esc chowa podpowiedzi, nie zamyka okna
      list.classList.add("hidden");
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(() => list.classList.add("hidden"), 150);
  });
}

function selectFirma(name) {
  document.getElementById("new-title").value = name;
  document.getElementById("autocomplete-list").classList.add("hidden");

  // Znajdź ostatni audyt tej firmy (posortuj po dacie malejąco)
  const last = allAudits
    .filter(a => a.Title === name)
    .sort((a, b) => (b.AuditDateStart || "").localeCompare(a.AuditDateStart || ""))
    [0];

  if (!last) return;

  // Pola do autofill — (id elementu, wartość z bazy)
  const fills = [
    ["new-program",  last.Program    || ""],
    ["new-standard", last.Standard   || ""],
    ["new-address",  last.Address    || ""],
    ["new-city",     last.City       || ""],
    ["new-postal",   last.PostalCode || ""],
    ["new-email",    last.ClientEmail|| ""],
    ["new-phone",    last.Phone      || ""],
    ["new-mobile",   last.Mobile     || ""],
  ];

  const filled = [];
  fills.forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (val) {
      el.value = val;
      el.classList.add("autofilled");
      setTimeout(() => el.classList.remove("autofilled"), 2000);
      filled.push(el.labels?.[0]?.textContent || id);
    }
  });

  // Banner informacyjny
  const banner = document.getElementById("autofill-banner");
  if (banner) {
    const dateStr = last.AuditDateStart ? ` (ostatni audyt: ${formatDate(last.AuditDateStart)})` : "";
    banner.innerHTML = `✅ Dane uzupełnione z bazy${dateStr} — możesz edytować każde pole`;
    banner.classList.remove("hidden");
  }
}

function openAddAuditModal() {
  ["new-title","new-standard","new-address","new-city","new-postal",
   "new-email","new-phone","new-mobile","new-notes"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  document.getElementById("new-program").value  = "";
  document.getElementById("new-projectid").value = "";
  document.getElementById("new-certbody").value = "CUC";
  document.getElementById("new-eudr-role").value = "Operator";
  document.getElementById("new-eudr-row").classList.add("hidden");
  updateProjectIdLabel();
  document.getElementById("new-type").value     = "";
  document.getElementById("new-kind").value     = "Audyt";
  syncKindType("new-kind", "new-type-row");
  document.getElementById("new-date").value     = "";
  document.getElementById("new-days").value     = "1";
  document.getElementById("new-mode").value     = "On-site";
  document.getElementById("new-quarter").value  = "";
  document.getElementById("new-year").value     = new Date().getFullYear();
  document.getElementById("new-status").value   = "PLANNED";
  const banner = document.getElementById("autofill-banner");
  if (banner) banner.classList.add("hidden");
  updateCustodyWarning("");
  renderDayBusy("new-daybusy", "");
  show("add-audit-overlay");
  addAuditSnapshot = formSnapshot("add-audit-overlay");
}

let addAuditSnapshot = null;
function requestCloseAddAudit() {
  if (addAuditSnapshot !== null && formSnapshot("add-audit-overlay") !== addAuditSnapshot && !confirm(UNSAVED_Q)) return;
  closeAddAudit();
}

function closeAddAudit() {
  addAuditSnapshot = null;
  hide("add-audit-overlay");
}

async function saveNewAudit() {
  const title   = document.getElementById("new-title").value.trim();
  const program = document.getElementById("new-program").value;
  const kind    = document.getElementById("new-kind").value;
  const type    = kind === "Audyt" ? document.getElementById("new-type").value : kind;
  const date    = document.getElementById("new-date").value;

  if (!title)   { showToast("Podaj nazwę firmy", "error"); return; }
  if (!program) { showToast("Wybierz program", "error"); return; }
  if (!type)    { showToast("Wybierz typ audytu", "error"); return; }
  if (!date)    { showToast("Podaj datę audytu", "error"); return; }

  const days = parseFloat(document.getElementById("new-days").value) || 1;
  const quarter = document.getElementById("new-quarter").value || detectQuarter(date);

  const g = id => (document.getElementById(id)?.value || "").trim();
  const prjRaw = g("new-projectid");
  const rec = {
    Title:          title,
    CertBody:       g("new-certbody") || "CUC",
    ProjectID:      prjRaw ? (isNaN(parseInt(prjRaw, 10)) ? null : parseInt(prjRaw, 10)) : null,
    Program:        program,
    AuditType:      type,
    Standard:       g("new-standard"),
    AuditDateStart: safeDate(date),
    AuditDays:      days,
    AuditMode:      g("new-mode") || "On-site",
    AuditStatus:    g("new-status") || "PLANNED",
    Proforma:       "Brak",
    Address:        g("new-address"),
    City:           g("new-city"),
    PostalCode:     g("new-postal"),
    ClientEmail:    g("new-email"),
    Phone:          g("new-phone"),
    Mobile:         g("new-mobile"),
    Quarter:        quarter,
    Year:           parseInt(g("new-year")) || new Date().getFullYear(),
    AuditorName:    MY_AUDITOR,
    Notes:          g("new-notes"),
  };
  if (!window.settleRateFieldMissing && isEudrCU(rec)) rec.EudrRole = g("new-eudr-role") || "Operator";

  const btn = document.getElementById("btn-save-new-audit");
  btn.textContent = "Zapisywanie...";
  btn.disabled = true;

  try {
    const newItem = await addAudit(rec);
    allAudits.push({ ...rec, Id: newItem?.Id || Date.now() });
    renderTable();
    showToast("Audyt dodany pomyślnie", "success");
    closeAddAudit();
  } catch(e) {
    showToast(`Błąd: ${e.message}`, "error");
  } finally {
    btn.textContent = "💾 Zapisz audyt";
    btn.disabled = false;
  }
}

// ============================================================
// HELPERS
// ============================================================
function formatDate(val) {
  if (!val) return "—";
  try { return new Date(val).toLocaleDateString("pl-PL"); }
  catch { return val; }
}

function shortType(t) {
  const map = {
    "Surveillance announced": "Surveillance",
    "Re-assessment":          "Re-assess.",
    "Re-Certification Audit": "Re-Cert.",
    "Certification Audit":    "Certif.",
    "Extension Audit":        "Extension",
    "Main Audit":             "Main",
  };
  return map[t] || t;
}
// Spotkanie / szkolenie u jednostki: NIE jest dniem audytowym — rozliczamy tylko koszty dojazdu i hotelu (Michał, nagranie 2026-09-30)
const MEETING_TYPES = ["Spotkanie", "Szkolenie"];
function isMeeting(a) { return MEETING_TYPES.includes(String((a && a.AuditType) || "").trim()); }
function kindOf(a) { return isMeeting(a) ? a.AuditType.trim() : "Audyt"; }
// Szkolenie EUDR prowadzone dla CU jest płatne jak dzień audytowy (stawka CUC_TRAIN_EUDR); inne spotkania/szkolenia = tylko koszty
function isPaidTraining(a) { return isMeeting(a) && String(a.AuditType).trim() === "Szkolenie" && bodyKey(a) === "CUC" && hasProgram(a, "EUDR"); }
function feeEligible(a) { return !isMeeting(a) || isPaidTraining(a); }
// Pole „Typ audytu” aktywne tylko dla rodzaju Audyt (spotkanie/szkolenie nie ma typu)
function syncKindType(kindId, typeRowId) {
  const k = document.getElementById(kindId), row = document.getElementById(typeRowId);
  if (!k || !row) return;
  const apply = () => { const isAudit = k.value === "Audyt"; row.classList.toggle("hidden", !isAudit); const t = row.querySelector("select"); if (t) t.disabled = !isAudit; };
  k.onchange = apply; apply();
}

// Stawka dzienna wg umowy z jednostką (CU: 1500 zł). Wartość NIE trafia do raportów, tylko iloczyn dni × stawka.
const DAY_RATES_KEY = "lfa-day-rates";
function getDayRates() {
  const def = { CUC: 1500, CUC_COMBO: 2100, CUC_EUDR: 2100, CUC_EUDR_DO: 700, SGS: 800, LF: null };   // CUC_EUDR_DO = EUDR dla CU, podmiot w łańcuchu dostaw (DO): 700 za usługę, nie za dzień (Michał 2026-11-05)   // CUC_EUDR = każda praca EUDR dla CU (audyt/weryfikacja/szkolenie) = 2100 (Michał 2026-10-09)   // CUC_COMBO = audyt łączony FSC+PEFC u CU (Michał 2026-10-07)   // wg umów (Michał 2026-09-30); nadpisanie w panelu Rozliczenie zapisuje się lokalnie
  try { const saved = JSON.parse(localStorage.getItem(DAY_RATES_KEY) || "{}"); if (saved.CUC_TRAIN_EUDR != null && saved.CUC_EUDR == null) saved.CUC_EUDR = saved.CUC_TRAIN_EUDR; Object.keys(saved).forEach(k => { if (k in def && saved[k] != null && !isNaN(+saved[k])) def[k] = +saved[k]; }); } catch {}
  return def;
}
function setDayRate(body, value) {
  const r = getDayRates(); r[body] = (value === "" || value == null || isNaN(+value)) ? null : +value;
  try { localStorage.setItem(DAY_RATES_KEY, JSON.stringify(r)); } catch {}
}
// Stawka dzienna audytu: 1) wpisana w audycie (SettleDayRate), 2) łączony FSC+PEFC u CU → CUC_COMBO, 3) stawka podmiotu
function dayRateOf(a) {
  if (a.SettleDayRate != null && a.SettleDayRate !== "" && !isNaN(+a.SettleDayRate)) return +a.SettleDayRate;
  const r = getDayRates(); const k = bodyKey(a);
  const v = (k === "CUC" && hasProgram(a, "EUDR")) ? r.CUC_EUDR : (k === "CUC" && isCombinedAudit(a)) ? r.CUC_COMBO : r[k];
  return v == null ? null : settleNum(v);
}
function dayRateSource(a) {
  if (a.SettleDayRate != null && a.SettleDayRate !== "" && !isNaN(+a.SettleDayRate)) return "stawka audytu";
  if (bodyKey(a) === "CUC" && hasProgram(a, "EUDR")) return "stawka EUDR (CU)";
  return (bodyKey(a) === "CUC" && isCombinedAudit(a)) ? "stawka łączona CU" : "stawka " + bodyLabel(a);
}
// Wynagrodzenie audytu: ręcznie wpisane SettleFee ma pierwszeństwo; inaczej dni × stawka jednostki; spotkanie = 0
// EUDR dla CU: importer / operator = stawka dzienna CUC_EUDR; podmiot w łańcuchu dostaw (DO) = stała opłata CUC_EUDR_DO za usługę
function isEudrCU(a) { return bodyKey(a) === "CUC" && hasProgram(a, "EUDR"); }
function isEudrDO(a) { return isEudrCU(a) && a.EudrRole === "DO"; }
const EUDR_ROLE_LABEL = { Operator: "Operator / importer", DO: "Podmiot w łańcuchu dostaw (DO)" };
function settleFeeOf(a) {
  if (a.SettleFee != null && a.SettleFee !== "") return { fee: settleNum(a.SettleFee), auto: false };
  if (isMeeting(a) && !isPaidTraining(a)) return { fee: 0, auto: true };
  // DO: stała opłata za usługę; wynegocjowana stawka w audycie (SettleDayRate) ma pierwszeństwo przed cennikiem (Michał 2026-11-05)
  if (isEudrDO(a)) { const own = a.SettleDayRate != null && a.SettleDayRate !== "" && !isNaN(+a.SettleDayRate); const r = own ? +a.SettleDayRate : getDayRates().CUC_EUDR_DO; return { fee: r == null ? 0 : settleNum(r), auto: true }; }
  const rate = dayRateOf(a), days = settleNum(a.AuditDays);
  return { fee: rate != null && days ? Math.round(days * rate * 100) / 100 : 0, auto: true };
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toggleRowPreview(id, clickedRow) {
  const preview = document.getElementById("preview-" + id);
  if (!preview) return;

  const isOpen = preview.style.display !== "none";

  // Zamknij wszystkie inne podglądy
  document.querySelectorAll(".row-preview-wrap").forEach(el => {
    el.style.display = "none";
  });
  document.querySelectorAll(".audit-row.row-expanded").forEach(el => {
    el.classList.remove("row-expanded");
  });

  if (!isOpen) {
    preview.style.display = "table-row";
    const tr = clickedRow || document.querySelector(`.audit-row[data-id="${id}"]`);
    if (tr) tr.classList.add("row-expanded");
  }
}

function programBadge(p) {
  const cls = {
    "FSC CoC": "fsc", "FSC": "fsc",
    "PEFC CoC": "pefc", "PEFC": "pefc",
    "KZR INiG": "kzr",
    "SURE": "sure",
    "EUDR": "eudr",
  };
  if (p && p.includes("+")) return p.split("+").map(x => programBadge(x.trim())).join(" ") + ' <span class="badge badge-combo" title="Audyt łączony — jeden dzień, stawka łączona">łączony</span>';
  const label = p === "FSC" ? "FSC CoC" : p === "PEFC" ? "PEFC CoC" : (p || "—");
  return `<span class="badge badge-${cls[p] || 'fsc'}">${label}</span>`;
}

function certBodyBadge(a) {
  return `<span class="badge badge-body-${bodyCls(a)}">${bodyLabel(a)}</span>`;
}

// Statusy: PLANNED = „Do planowania” (termin CU, bez daty LF), SCHEDULED = „Zaplanowany” (termin uzgodniony) — rozdzielone na prośbę Michała 2026-10-07
const STATUS_LABELS = { PLANNED: "PLANNED", SCHEDULED: "SCHEDULED", DONE: "DONE", REJECTED: "REJECTED", CHANGE: "CHANGE" };   // Invoice usunięty 2026-10-07 → SCHEDULED   // etykiety angielskie (Michał 2026-10-07)
function statusLabel(s) { return STATUS_LABELS[s] || s || "—"; }
function statusBadge(s) {
  const cls = { PLANNED:"planned", SCHEDULED:"scheduled", DONE:"done", REJECTED:"rejected", CHANGE:"change" };
  return `<span class="badge badge-${cls[s] || 'planned'}">${statusLabel(s)}</span>`;
}

function proformaBadge(p) {
  const map = { "Brak":"brak", "Wysłana":"wysłana", "Zapłacona":"zapłacona" };
  return `<span class="badge badge-proforma-${map[p] || 'brak'}">${p || "Brak"}</span>`;
}

function show(id) { document.getElementById(id).classList.remove("hidden"); }
function hide(id) { document.getElementById(id).classList.add("hidden"); }

function showToast(msg, type = "success") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = `toast ${type}`;
  t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 3500);
}

// ============================================================
// START
// ============================================================
init();

// ============================================================
// ZMIANY AUDYTORA
// ============================================================
let auditHistory = {};      // { year: { "prj_program": { prj, title, program, auditor } } }
let changesFilesByYear = {}; // { year: [{filename, count}] }
// ============================================================
// LF ASSURANCE — kolory wyłącznie z tokenów CSS (--lfa-*), motyw jasny/ciemny
// ============================================================
const LfaTheme = (function () {
  const KEY = "lfa-theme";
  const cache = new Map();
  let probe = null;
  function resolve(token) {
    // Kolor rozwiązany przez przeglądarkę (var(), color-mix()) → zapis rgb lub color(srgb …)
    if (!probe) { probe = document.createElement("span"); probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none"; document.body.appendChild(probe); }
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  }
  function triplet(token, mode) {
    const k = (mode || current()) + token;
    if (cache.has(k)) return cache.get(k);
    const prev = document.documentElement.getAttribute("data-theme");
    if (mode) document.documentElement.setAttribute("data-theme", mode);
    const c = resolve(token);
    if (mode) { if (prev) document.documentElement.setAttribute("data-theme", prev); else document.documentElement.removeAttribute("data-theme"); }
    let out = [22, 38, 63], alpha = 1;
    let m = c.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/);
    if (m) out = [+m[1], +m[2], +m[3]];
    else if ((m = c.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?/))) out = [m[1], m[2], m[3]].map(v => +v * 255);
    if (m && m[4] != null) alpha = String(m[4]).endsWith("%") ? parseFloat(m[4]) / 100 : +m[4];
    if (alpha < 1) { const bg = (mode || current()) === "dark" ? 24 : 255; out = out.map(v => v * alpha + bg * (1 - alpha)); }   // kolor półprzezroczysty → na tle
    out = out.map(Math.round);
    cache.set(k, out);
    return out;
  }
  function cssColor(token, mode) { const [r, g, b] = triplet(token, mode); return `rgb(${r}, ${g}, ${b})`; } // lfa-allow (wartość z tokenu)
  function current() { return document.documentElement.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); }
  function apply(mode) {
    if (mode) document.documentElement.setAttribute("data-theme", mode); else document.documentElement.removeAttribute("data-theme");
    try { mode ? localStorage.setItem(KEY, mode) : localStorage.removeItem(KEY); } catch {}
    cache.clear();
    const b = document.getElementById("btn-theme");
    if (b) b.textContent = current() === "dark" ? "☀️" : "🌙";
  }
  function init() {
    let saved = null; try { saved = localStorage.getItem(KEY); } catch {}
    apply(saved === "dark" || saved === "light" ? saved : null);
    const b = document.getElementById("btn-theme");
    if (b) b.onclick = () => apply(current() === "dark" ? "light" : "dark");
  }
  return { triplet, cssColor, current, apply, init };
})();

async function saveBlobFile(blob, filename) {
  const standalone = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if ((standalone || isIOS) && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
function saveWorkbook(wb, filename) { return saveBlobFile(new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: XLSX_MIME }), filename); }

let pdfFontRegular = null;  // base64 Archivo-Regular (LF Assurance)
let pdfFontBold    = null;  // base64 Archivo-SemiBold

const LS_HISTORY_KEY = "auditHistory_v1";
const LS_FILES_KEY   = "changesFilesByYear_v1";

function saveHistoryToStorage() {
  try {
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(auditHistory));
    localStorage.setItem(LS_FILES_KEY,   JSON.stringify(changesFilesByYear));
  } catch(e) { console.warn("localStorage save failed:", e); }
}

function loadHistoryFromStorage() {
  try {
    const h = localStorage.getItem(LS_HISTORY_KEY);
    const f = localStorage.getItem(LS_FILES_KEY);
    if (h) auditHistory       = JSON.parse(h);
    if (f) changesFilesByYear = JSON.parse(f);
  } catch(e) { console.warn("localStorage load failed:", e); }
}

function restoreChangesUI() {
  if (!Object.keys(auditHistory).length) return;
  const container = document.getElementById("changes-loaded-files");
  container.innerHTML = "";
  // Odtwórz chipy dla każdego roku
  Object.keys(auditHistory).sort().forEach(year => {
    const files = changesFilesByYear[year] || [];
    const totalRec = Object.keys(auditHistory[year] || {}).length;
    const chip = document.createElement("div");
    chip.className = "loaded-file-chip";
    chip.dataset.year = year;
    chip.title = files.map(f => f.filename).join(", ");
    chip.innerHTML = `📁 <strong>${year}</strong> — ${files.length || "?"} plik${files.length === 1 ? "" : "i"} <span class="chip-count">${totalRec} rek.</span>`;
    container.appendChild(chip);
  });
  document.getElementById("changes-table-wrapper").style.display = "";
  renderChangesTable();
}

function clearHistory() {
  if (!confirm("Wyczyścić wszystkie wgrane dane historyczne?")) return;
  auditHistory = {};
  changesFilesByYear = {};
  localStorage.removeItem(LS_HISTORY_KEY);
  localStorage.removeItem(LS_FILES_KEY);
  document.getElementById("changes-loaded-files").innerHTML = "";
  document.getElementById("changes-table-wrapper").style.display = "none";
  document.getElementById("btn-changes-clear").style.display = "none";
  // Reset year filter options
  const yrSel = document.getElementById("changes-year-filter");
  yrSel.innerHTML = `<option value="">Wszystkie lata</option>`;
  // Reset table body
  document.getElementById("changes-tbody").innerHTML =
    `<tr><td colspan="4" class="loading">Wgraj pliki aby zobaczyć dane</td></tr>`;
  showToast("Dane wyczyszczone", "success");
}

async function loadPdfFonts() {
  async function ttfToBase64(url) {
    const r = await fetch(url);
    const buf = await r.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  try {
    if (!pdfFontRegular) pdfFontRegular = await ttfToBase64("fonts/lfa/Archivo-Regular.ttf");
    if (!pdfFontBold)    pdfFontBold    = await ttfToBase64("fonts/lfa/Archivo-SemiBold.ttf");
  } catch(e) { console.warn("Nie udało się załadować fontów PDF:", e); }
}

function registerPdfFonts(doc) {
  if (pdfFontRegular) {
    doc.addFileToVFS("Archivo-Regular.ttf", pdfFontRegular);
    doc.addFont("Archivo-Regular.ttf", "Archivo", "normal");
  }
  if (pdfFontBold) {
    doc.addFileToVFS("Archivo-SemiBold.ttf", pdfFontBold);
    doc.addFont("Archivo-SemiBold.ttf", "Archivo", "bold");
  }
}

function setupChanges() {
  loadPdfFonts();
  loadHistoryFromStorage();
  restoreChangesUI();

  const dropZone = document.getElementById("changes-drop-zone");
  dropZone.addEventListener("dragover", e => { e.preventDefault(); dropZone.classList.add("drag-over"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", e => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    [...e.dataTransfer.files].forEach(handleHistoryFile);
  });
  // btn-changes-pick to teraz <label for="changes-file"> — nie potrzebuje JS click

  document.getElementById("changes-file").addEventListener("change", e => {
    [...e.target.files].forEach(handleHistoryFile);
    e.target.value = "";
  });

  document.getElementById("changes-auditor-filter").addEventListener("change", renderChangesTable);
  document.getElementById("changes-program-filter").addEventListener("change", renderChangesTable);
  document.getElementById("changes-year-filter").addEventListener("change", renderChangesTable);
  document.getElementById("changes-only-filter").addEventListener("change", renderChangesTable);
  document.getElementById("btn-pdf-rzeznik").addEventListener("click", generatePdfRzeznik);
  document.getElementById("btn-changes-clear").addEventListener("click", clearHistory);

  // Pokaż przycisk wyczyść jeśli są dane
  if (Object.keys(auditHistory).length) {
    document.getElementById("btn-changes-clear").style.display = "";
  }
}

function handleHistoryFile(file) {
  if (!file.name.match(/\.xlsx?$/i)) return;

  const yearMatch = file.name.match(/(\d{4})/);
  const year = yearMatch ? parseInt(yearMatch[1]) : null;
  if (!year || year < 2020 || year > 2035) {
    showToast(`Nie można wykryć roku z nazwy: ${file.name}`, "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: "array", cellText: false, cellNF: false });
      const ws = wb.Sheets[wb.SheetNames[0]];

      // Napraw błędny !ref (niektóre pliki CUC mają za mały zakres w metadanych)
      const allAddrs = Object.keys(ws).filter(k => !k.startsWith("!"));
      if (allAddrs.length > 0) {
        const decoded = allAddrs.map(a => XLSX.utils.decode_cell(a));
        const maxR = Math.max(...decoded.map(d => d.r));
        const maxC = Math.max(...decoded.map(d => d.c));
        ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
      }

      const range = XLSX.utils.decode_range(ws["!ref"] || "A1:A1");

      // Pomocnik: pobierz wartość komórki jako string
      const getVal = (row, col) => {
        const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })];
        if (!cell) return "";
        // inlineStr, shared string i formula — wszystkie zwracają v lub w
        const v = cell.w !== undefined ? cell.w : (cell.v !== undefined ? cell.v : "");
        return String(v).trim();
      };

      // Znajdź wiersz nagłówkowy (szukaj "project ref" w kolumnie A)
      let headerRow = -1;
      for (let r = range.s.r; r <= Math.min(range.s.r + 15, range.e.r); r++) {
        if (getVal(r, 0).toLowerCase().includes("project ref")) {
          headerRow = r; break;
        }
      }
      if (headerRow === -1) {
        showToast(`Brak nagłówków w: ${file.name}`, "error"); return;
      }

      // Znajdź indeksy kolumn po nazwie
      let cPrj = -1, cName = -1, cProg = -1, cAud = -1;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const h = getVal(headerRow, c).toLowerCase();
        if (h.includes("project ref"))  cPrj  = c;
        if (h.includes("project name")) cName = c;
        if (h.includes("subprogram"))   cProg = c;
        if (h.includes("inspector"))    cAud  = c;
      }

      if (!auditHistory[year]) auditHistory[year] = {};
      let count = 0;

      for (let r = headerRow + 1; r <= range.e.r; r++) {
        const prjRaw = getVal(r, cPrj);
        if (!prjRaw) continue;
        const prj = parseInt(prjRaw.replace(/\D/g, ""));
        if (!prj) continue;

        const title   = getVal(r, cName);
        const program = normProgram(getVal(r, cProg)) || getVal(r, cProg);
        const auditor = normAuditor(getVal(r, cAud));
        if (!title || !auditor) continue;

        const key = `${prj}_${normProgramKey(program)}`;
        auditHistory[year][key] = { prj, title, program, auditor };
        count++;
      }

      showToast(`✓ ${file.name} — ${count} rekordów (${year})`, "success");
      updateChangesLoadedUI(file.name, year, count);
      saveHistoryToStorage();
      document.getElementById("btn-changes-clear").style.display = "";
      renderChangesTable();
    } catch(err) {
      showToast(`Błąd ${file.name}: ${err.message}`, "error");
      console.error(err);
    }
  };
  reader.readAsArrayBuffer(file);
}

function updateChangesLoadedUI(filename, year, count) {
  // Akumuluj pliki dla danego roku
  if (!changesFilesByYear[year]) changesFilesByYear[year] = [];
  const existingEntry = changesFilesByYear[year].find(f => f.filename === filename);
  if (existingEntry) existingEntry.count = count;
  else changesFilesByYear[year].push({ filename, count });

  const container = document.getElementById("changes-loaded-files");
  const existingChip = container.querySelector(`[data-year="${year}"]`);
  if (existingChip) existingChip.remove();

  // Całkowita liczba unikalnych rekordów dla roku (z auditHistory)
  const totalRec = Object.keys(auditHistory[year] || {}).length;
  const files = changesFilesByYear[year];
  const fileCount = files.length;
  const fileNames = files.map(f => f.filename).join(", ");

  const chip = document.createElement("div");
  chip.className = "loaded-file-chip";
  chip.dataset.year = year;
  chip.title = fileNames;
  chip.innerHTML = `📁 <strong>${year}</strong> — ${fileCount} plik${fileCount === 1 ? "" : "i"} <span class="chip-count">${totalRec} rek.</span>`;
  container.appendChild(chip);
  document.getElementById("changes-table-wrapper").style.display = "";
}

function buildHistoryMap() {
  const map = {};
  Object.entries(auditHistory).forEach(([year, records]) => {
    Object.entries(records).forEach(([key, rec]) => {
      if (!map[key]) map[key] = { prj: rec.prj, title: rec.title, program: rec.program, years: {} };
      map[key].years[year] = rec.auditor;
    });
  });
  return map;
}

function renderChangesTable() {
  const years = Object.keys(auditHistory).map(Number).sort();
  if (!years.length) return;

  // Dynamic headers
  document.getElementById("changes-thead").innerHTML = `<tr>
    <th>PRJ</th><th>Firma</th><th>Program</th>
    ${years.map(y => `<th>${y}</th>`).join("")}
    <th>Zmiana</th>
  </tr>`;

  const map = buildHistoryMap();
  const auditorFilter = document.getElementById("changes-auditor-filter").value;
  const programFilter = document.getElementById("changes-program-filter").value;
  const yearFilter    = document.getElementById("changes-year-filter").value;
  const onlyChanges   = document.getElementById("changes-only-filter").checked;

  // Kolumny lat do wyświetlenia (filtrowane jeśli wybrany rok)
  const visibleYears = yearFilter ? [Number(yearFilter)] : years;

  // Nagłówki — tylko widoczne lata
  document.getElementById("changes-thead").innerHTML = `<tr>
    <th>PRJ</th><th>Firma</th><th>Program</th>
    ${visibleYears.map(y => `<th>${y}</th>`).join("")}
    <th>Zmiana</th>
  </tr>`;

  let rows = Object.values(map).map(r => {
    // hasChange i hasRzeznik zawsze na podstawie WSZYSTKICH lat
    const allVals = years.map(y => r.years[String(y)] || null).filter(Boolean);
    const hasChange  = new Set(allVals).size > 1;
    const hasRzeznik = allVals.includes(MY_AUDITOR);
    return { ...r, hasChange, hasRzeznik };
  });

  if (programFilter) rows = rows.filter(r => normProgramKey(r.program) === normProgramKey(programFilter));
  if (auditorFilter) rows = rows.filter(r => Object.values(r.years).includes(auditorFilter));
  // Filtr roku: pokaż tylko wiersze, które mają audytora w wybranym roku
  if (yearFilter)    rows = rows.filter(r => r.years[yearFilter]);
  if (onlyChanges)   rows = rows.filter(r => r.hasChange);

  rows.sort((a, b) => {
    const aTop = a.hasChange && a.hasRzeznik;
    const bTop = b.hasChange && b.hasRzeznik;
    if (aTop && !bTop) return -1;
    if (!aTop && bTop) return 1;
    if (a.hasChange && !b.hasChange) return -1;
    if (!a.hasChange && b.hasChange) return 1;
    return a.title.localeCompare(b.title, "pl");
  });

  // Aktualizuj dropdown audytorów
  const allNames = [...new Set(Object.values(map).flatMap(r => Object.values(r.years)))].filter(Boolean)
    .sort((a, b) => a === MY_AUDITOR ? -1 : b === MY_AUDITOR ? 1 : a.localeCompare(b, "pl"));
  const sel = document.getElementById("changes-auditor-filter");
  const cur = sel.value;
  sel.innerHTML = `<option value="">Wszyscy audytorzy</option>` +
    allNames.map(n => `<option value="${n}"${n === cur ? " selected" : ""}>${n}</option>`).join("");

  // Aktualizuj dropdown lat
  const yrSel = document.getElementById("changes-year-filter");
  const curYr = yrSel.value;
  yrSel.innerHTML = `<option value="">Wszystkie lata</option>` +
    years.map(y => `<option value="${y}"${String(y) === curYr ? " selected" : ""}>${y}</option>`).join("");

  const tbody = document.getElementById("changes-tbody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="${3 + visibleYears.length + 1}" class="loading">Brak wyników</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const rowCls = r.hasChange && r.hasRzeznik ? "change-row-rzeznik"
                 : r.hasChange ? "change-row" : "";

    // Komórki tylko dla widocznych lat
    const yearCells = visibleYears.map(y => {
      const aud = r.years[String(y)];
      if (!aud) return `<td class="ch-cell ch-empty">—</td>`;
      const cls = aud === MY_AUDITOR ? "ch-cell ch-rzeznik" : "ch-cell";
      return `<td class="${cls}" title="${aud}">${shortAuditor(aud)}</td>`;
    }).join("");

    const indicator = r.hasChange && r.hasRzeznik ? `<td class="ch-ind ch-ind-rzeznik">⚡ Rzeźnik</td>`
                    : r.hasChange                 ? `<td class="ch-ind ch-ind-change">🔄 Zmiana</td>`
                    :                               `<td class="ch-ind">—</td>`;
    return `<tr class="${rowCls}">
      <td class="prj-col">${r.prj}</td>
      <td class="firm-col" title="${r.title}">${r.title.length > 42 ? r.title.slice(0, 40) + "…" : r.title}</td>
      <td>${programBadge(r.program)}</td>
      ${yearCells}${indicator}
    </tr>`;
  }).join("");
}

function shortAuditor(name) {
  if (!name) return "—";
  const p = name.trim().split(" ");
  return p.length >= 2 ? `${p[0]} ${p[1][0]}.` : name;
}

// ============================================================
// PDF — RZEŹNIK MICHAŁ
// ============================================================
async function generatePdfRzeznik() {
  const years = Object.keys(auditHistory).map(Number).sort();
  if (!years.length) { showToast("Najpierw wgraj pliki Auditsoverview", "error"); return; }

  const programFilter = document.getElementById("changes-program-filter").value.trim();
  const auditorFilter = document.getElementById("changes-auditor-filter").value.trim();
  const yearFilter    = document.getElementById("changes-year-filter").value.trim();

  showToast("Generowanie PDF…", "info");
  await loadPdfFonts();

  try {
    const map = buildHistoryMap();
    const cameToRzeznik = [], leftRzeznik = [], stayedRzeznik = [];
    const programLabel = programFilter || "Wszystkie systemy";

    const allYears = Object.keys(auditHistory).map(Number).sort();
    const activeYears = yearFilter
      ? allYears.filter(y => y <= Number(yearFilter)).slice(-2)
      : allYears;

    let records = Object.values(map);
    if (programFilter) records = records.filter(r => normProgramKey(r.program) === normProgramKey(programFilter));
    if (auditorFilter) records = records.filter(r => Object.values(r.years).includes(auditorFilter));
    if (yearFilter)    records = records.filter(r => r.years[yearFilter]);

    records.forEach(r => {
      const vals = activeYears.map(y => r.years[String(y)] || null);
      const hasRzeznik = vals.includes(MY_AUDITOR);
      if (!hasRzeznik) return;
      const hasOther = vals.some(v => v && v !== MY_AUDITOR);
      if (!hasOther) {
        const lastYear = String(activeYears[activeYears.length - 1]);
        const prevYears = activeYears.slice(0, -1).map(String);
        const isNewClient = prevYears.length > 0 && prevYears.every(y => !r.years[y]);
        if (isNewClient) {
          cameToRzeznik.push({ ...r, from: "nowy klient", year: Number(lastYear) });
        } else {
          stayedRzeznik.push(r);
        }
        return;
      }
      for (let i = 0; i < activeYears.length - 1; i++) {
        const prev = r.years[String(activeYears[i])];
        const next = r.years[String(activeYears[i + 1])];
        if (prev && next && prev !== next) {
          if (next === MY_AUDITOR) cameToRzeznik.push({ ...r, from: prev, year: activeYears[i + 1] });
          if (prev === MY_AUDITOR) leftRzeznik.push({ ...r, to: next,   year: activeYears[i + 1] });
        }
      }
    });

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    registerPdfFonts(doc);
    const F = pdfFontRegular ? "Archivo" : "helvetica";

    // ── LF Assurance: kolory dokumentu z tokenów --lfa-* (dokument zawsze w wersji jasnej) ──
    const T = (t) => LfaTheme.triplet(t, "light");
    const NAVY    = T("--lfa-primary");
    const NAVY900 = T("--lfa-granat-deep");
    const NAVY100 = T("--lfa-info-bg");
    const GREEN   = T("--lfa-success-fg");     // sukces = granat + ✓ (brak zieleni w palecie)
    const GREEN100= T("--lfa-success-bg");
    const DANGER  = T("--lfa-accent");         // bordo
    const DANGER_BG=T("--lfa-danger-bg");
    const INK     = T("--lfa-text");
    const S700    = T("--lfa-text");
    const S500    = T("--lfa-text-muted");
    const S300    = T("--lfa-border-strong");
    const S200    = T("--lfa-border");
    const S100    = T("--lfa-surface-3");
    const S50     = T("--lfa-surface-2");
    const WHITE   = T("--lfa-surface");

    const now   = new Date();
    const dd    = String(now.getDate()).padStart(2,"0");
    const mm_   = String(now.getMonth()+1).padStart(2,"0");
    const yyyy  = now.getFullYear();
    const dateStr = `${dd}.${mm_}.${yyyy}`;

    // ── Szablon strony (header + footer) — rysowany na końcu ────
    function drawPageTemplate(pageNum, totalPages) {
      // Pasek navy górny (32mm)
      doc.setFillColor(...NAVY900);
      doc.rect(0, 0, 210, 32, "F");

      // Zielony akcent (3mm)
      doc.setFillColor(...GREEN);
      doc.rect(0, 32, 210, 3, "F");

      // Nazwa firmy (tekst zamiast logo)
      doc.setTextColor(...WHITE);
      doc.setFontSize(11); doc.setFont(F, "bold");
      doc.text("LOGISTICFIT", 14, 19);

      // Prawa strona headera
      doc.setTextColor(184, 192, 224);  // --fg-on-dark-2
      doc.setFontSize(6.5); doc.setFont(F, "normal");
      doc.text("RAPORT ZMIAN AUDYTORA", 196, 10, { align: "right" });
      doc.setTextColor(...WHITE);
      doc.setFontSize(11); doc.setFont(F, "bold");
      doc.text("Michał Rzeźnik", 196, 18, { align: "right" });
      doc.setFontSize(7.5); doc.setFont(F, "normal");
      doc.setTextColor(...GREEN);
      doc.text(programLabel, 196, 25, { align: "right" });

      // Stopka
      doc.setDrawColor(...S200);
      doc.setLineWidth(0.25);
      doc.line(14, 283, 196, 283);
      doc.setFontSize(6.5); doc.setFont(F, "normal");
      doc.setTextColor(...S500);
      doc.text("LFA CRM System  ·  Dokument poufny  ·  " + dateStr, 14, 288.5);
      doc.text(pageNum + " / " + totalPages, 196, 288.5, { align: "right" });
    }

    // ── Breadcrumb / meta (str. 1, poniżej headera) ─────────────
    // Zaczyna od y=43 (32 header + 3 green + 8 gap)
    let y = 43;

    doc.setFontSize(7); doc.setFont(F, "normal");
    doc.setTextColor(...S500);
    const metaParts = ["Lata: " + activeYears.join(", ")];
    if (programFilter) metaParts.push("System: " + programLabel);
    if (yearFilter)    metaParts.push("Rok: " + yearFilter);
    doc.text(metaParts.join("   ·   "), 14, y);

    y += 10;

    // ── 4 KPI Cards (białe, z bordem — styl dashboard) ───────────
    const total = stayedRzeznik.length + cameToRzeznik.length + leftRzeznik.length;
    const kpis = [
      { overline: "KLIENTÓW ŁĄCZNIE",  val: total,                valColor: NAVY,   bg: WHITE,    border: S200 },
      { overline: "NOWI KLIENCI",       val: cameToRzeznik.length, valColor: GREEN,  bg: GREEN100, border: GREEN },
      { overline: "ODESZLI KLIENCI",    val: leftRzeznik.length,   valColor: DANGER, bg: DANGER_BG,border: DANGER },
      { overline: "STALI KLIENCI",      val: stayedRzeznik.length, valColor: NAVY,   bg: S50,      border: S200 },
    ];
    const cardW = 43, cardH = 28, cardGap = 3;
    kpis.forEach((k, i) => {
      const cx = 14 + i * (cardW + cardGap);
      // Karta
      doc.setFillColor(...k.bg);
      doc.setDrawColor(...k.border);
      doc.setLineWidth(0.4);
      doc.roundedRect(cx, y, cardW, cardH, 2.5, 2.5, "FD");
      // Overline label
      doc.setFontSize(5.5); doc.setFont(F, "bold");
      doc.setTextColor(...S500);
      doc.text(k.overline, cx + cardW / 2, y + 7, { align: "center" });
      // Liczba
      doc.setFontSize(26); doc.setFont(F, "bold");
      doc.setTextColor(...k.valColor);
      doc.text(String(k.val), cx + cardW / 2, y + 21, { align: "center" });
    });
    y += cardH + 14;

    // ── Helper: section header (overline + title) ────────────────
    function sectionHeading(overline, title, yPos) {
      // Overline
      doc.setFontSize(6); doc.setFont(F, "bold");
      doc.setTextColor(...S500);
      doc.text(overline, 14, yPos);
      // Title
      doc.setFontSize(11); doc.setFont(F, "bold");
      doc.setTextColor(...INK);
      doc.text(title, 14, yPos + 6);
      // Divider
      doc.setDrawColor(...S200);
      doc.setLineWidth(0.25);
      doc.line(14, yPos + 9, 196, yPos + 9);
      return yPos + 13;
    }

    // ── Style tabel ──────────────────────────────────────────────
    const tblStyles = {
      font: F, fontSize: 7.5,
      cellPadding: { top: 2.5, right: 3.5, bottom: 2.5, left: 3.5 },
      textColor: S700,
      lineColor: S200, lineWidth: 0.2,
    };
    const tblHead = (accent) => ({
      fillColor: S100, textColor: S500,
      fontStyle: "bold", fontSize: 6.5, font: F,
      halign: "left",
    });
    const tblAlt  = { fillColor: S50 };
    const tblM    = { top: 45, left: 14, right: 14 };
    const cols4   = {
      0: { cellWidth: 16, halign: "right", textColor: S500 },
      1: { cellWidth: 78 },
      2: { cellWidth: 22 },
      3: { cellWidth: 46 },
      4: { cellWidth: 14, halign: "center" },
    };

    // ── Nowi klienci ─────────────────────────────────────────────
    if (cameToRzeznik.length) {
      y = sectionHeading("ZMIANY · NOWI", "Nowi klienci Rzeźnika", y);
      doc.autoTable({
        startY: y,
        head: [["PRJ", "Firma", "Program", "Poprzedni audytor", "Rok"]],
        body: cameToRzeznik.map(r => [
          r.prj,
          r.title.length > 46 ? r.title.slice(0, 44) + "…" : r.title,
          r.program, r.from, r.year,
        ]),
        styles: tblStyles, headStyles: tblHead(GREEN),
        alternateRowStyles: tblAlt, columnStyles: cols4,
        margin: tblM,
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 4) {
            d.cell.styles.textColor = GREEN;
            d.cell.styles.fontStyle = "bold";
          }
        },
      });
      y = doc.lastAutoTable.finalY + 14;
    }

    // ── Odeszli klienci ──────────────────────────────────────────
    if (leftRzeznik.length) {
      if (y > 224) { doc.addPage(); y = 48; }
      y = sectionHeading("ZMIANY · ODESZLI", "Klienci, którzy odeszli od Rzeźnika", y);
      doc.autoTable({
        startY: y,
        head: [["PRJ", "Firma", "Program", "Nowy audytor", "Rok"]],
        body: leftRzeznik.map(r => [
          r.prj,
          r.title.length > 46 ? r.title.slice(0, 44) + "…" : r.title,
          r.program, r.to, r.year,
        ]),
        styles: tblStyles, headStyles: tblHead(DANGER),
        alternateRowStyles: tblAlt, columnStyles: cols4,
        margin: tblM,
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 4) {
            d.cell.styles.textColor = DANGER;
            d.cell.styles.fontStyle = "bold";
          }
        },
      });
      y = doc.lastAutoTable.finalY + 14;
    }

    // ── Stali klienci ────────────────────────────────────────────
    if (stayedRzeznik.length) {
      if (y > 218) { doc.addPage(); y = 48; }
      y = sectionHeading("KLIENCI STALI", "Stali klienci Rzeźnika", y);
      const stayCols = {
        0: { cellWidth: 16, halign: "right", textColor: S500 },
        1: { cellWidth: 84 },
        2: { cellWidth: 24 },
      };
      years.forEach((yr, idx) => {
        stayCols[3 + idx] = { cellWidth: 14, halign: "center" };
      });
      doc.autoTable({
        startY: y,
        head: [["PRJ", "Firma", "Program", ...years.map(String)]],
        body: stayedRzeznik.map(r => [
          r.prj,
          r.title.length > 46 ? r.title.slice(0, 44) + "…" : r.title,
          r.program,
          ...years.map(yr => r.years[String(yr)] ? "✓" : "–"),
        ]),
        styles: tblStyles, headStyles: tblHead(NAVY),
        alternateRowStyles: tblAlt, columnStyles: stayCols,
        margin: tblM,
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index >= 3) {
            const v = d.cell.raw;
            d.cell.styles.textColor = v === "✓" ? GREEN : S300;
            d.cell.styles.fontStyle = v === "✓" ? "bold" : "normal";
          }
        },
      });
    }

    // ── Narysuj szablon na wszystkich stronach ───────────────────
    const totalPages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      drawPageTemplate(i, totalPages);
    }

    doc.save("Raport_Rzeznik_" + yyyy + "-" + mm_ + "-" + dd + ".pdf");
    showToast("PDF wygenerowany — " + programLabel, "success");

  } catch(err) {
    showToast("Błąd generowania PDF: " + err.message, "error");
    console.error("PDF error:", err);
  }
}

// ============================================================
// MODUŁ: OPIEKA NAD SZYMONEM (harmonogram opieki ojca)
// Samowystarczalny — własny localStorage, prefiks op-/Opieka.
// ============================================================
// ============================================================
// MODUŁ: MAPA AUDYTÓW (Leaflet + OpenStreetMap + Nominatim)
// ============================================================
const MapModule = (function () {
  const GEO_CACHE_KEY = "auditGeoCache_v1";
  // Kolory statusów z tokenów LF Assurance (wersja jasna — markery leżą na jasnych kaflach OSM)
  const STATUS_TOKENS = {
    PLANNED:  "--lfa-map-planned",
    SCHEDULED: "--lfa-map-planned",
    DONE:     "--lfa-map-done",
    REJECTED: "--lfa-map-rejected",
    CHANGE:   "--lfa-map-change",
  };

  let map = null;
  let markers = [];
  let geoCache = {};
  let geocodeQueue = [];
  let geocoding = false;

  function loadCache() {
    try { geoCache = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || "{}"); } catch { geoCache = {}; }
  }
  function saveCache() {
    try { localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(geoCache)); } catch {}
  }

  function cityKey(city) { return (city || "").trim().toLowerCase(); }

  function initMap() {
    if (map) return;
    // Fix Leaflet icon paths (bundled locally)
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({ iconUrl: "marker-icon.png", iconRetinaUrl: "marker-icon-2x.png", shadowUrl: "marker-shadow.png" });

    map = L.map("audit-map", { zoomControl: true }).setView([52.0, 19.5], 6);
    // Kafle: Esri Light Gray (bez klucza; OSM zablokował aplikację 403, CARTO wymaga klucza API — 2026-10-07).
    // Szary podkład + osobna warstwa etykiet: stonowany jak paleta LF Assurance, markery granat/bordo dobrze widoczne.
    const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
    const esriAttr = 'Tiles © <a href="https://www.esri.com/">Esri</a> — Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    const base = L.tileLayer(ESRI + "Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { attribution: esriAttr, maxZoom: 16 }).addTo(map);
    const labels = L.tileLayer(ESRI + "Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "shadowPane" }).addTo(map);
    let fellBack = false;
    base.on("tileerror", () => {
      if (fellBack) return; fellBack = true;
      map.removeLayer(base); map.removeLayer(labels);
      L.tileLayer(ESRI + "World_Street_Map/MapServer/tile/{z}/{y}/{x}", { attribution: esriAttr, maxZoom: 18 }).addTo(map);
    });
  }

  function clearMarkers() {
    markers.forEach(m => map.removeLayer(m));
    markers = [];
  }

  function statusColor(status) { return LfaTheme.cssColor(STATUS_TOKENS[status] || "--lfa-map-other", "light"); } // kafle OSM są jasne

  function circleMarker(latlng, color, count) {
    const size = Math.min(10 + count * 4, 32);
    return L.circleMarker(latlng, {
      radius: size,
      fillColor: color,
      color: LfaTheme.cssColor("--lfa-map-ring", "light"),
      weight: 2,
      opacity: 1,
      fillOpacity: 0.85,
    });
  }

  function buildPopup(city, audits) {
    const lines = audits.slice(0, 20).map(a => {
      const date = a.AuditDateStart ? String(a.AuditDateStart).substring(0, 10) : "—";
      const color = statusColor(a.AuditStatus);
      return `<li style="margin-bottom:5px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:5px;flex-shrink:0"></span><strong>${a.Title || "—"}</strong><br><span class="lfa-map-muted" style="font-size:11px">${a.Program || ""} · ${a.AuditStatus || ""} · ${date}</span></li>`;
    }).join("");
    const more = audits.length > 20 ? `<li class="lfa-map-muted" style="font-size:11px">…i ${audits.length - 20} więcej</li>` : "";
    return `<div style="min-width:220px;max-width:300px"><strong style="font-size:14px">${city}</strong><br><span class="lfa-map-muted" style="font-size:12px">${audits.length} audyt${audits.length === 1 ? "" : audits.length < 5 ? "y" : "ów"}</span><ul style="margin:8px 0 0;padding-left:0;list-style:none;max-height:200px;overflow-y:auto">${lines}${more}</ul></div>`;
  }

  function renderMarkers(audits) {
    clearMarkers();
    // Grupuj wg miasta
    const byCity = {};
    audits.forEach(a => {
      const city = (a.City || "").trim();
      if (!city) return;
      const k = cityKey(city);
      if (!byCity[k]) byCity[k] = { city, audits: [] };
      byCity[k].audits.push(a);
    });

    Object.values(byCity).forEach(({ city, audits: cityAudits }) => {
      const coords = geoCache[cityKey(city)];
      if (!coords) return;
      // Kolor = najczęstszy status w tym mieście
      const statusCount = {};
      cityAudits.forEach(a => { statusCount[a.AuditStatus] = (statusCount[a.AuditStatus] || 0) + 1; });
      const topStatus = Object.entries(statusCount).sort((a, b) => b[1] - a[1])[0]?.[0];
      const color = statusColor(topStatus);
      const m = circleMarker([coords.lat, coords.lon], color, cityAudits.length);
      m.bindPopup(buildPopup(city, cityAudits), { maxWidth: 320 });
      // Etykieta liczby
      if (cityAudits.length > 1) {
        m.bindTooltip(String(cityAudits.length), { permanent: true, direction: "center", className: "map-count-label" });
      }
      m.addTo(map);
      markers.push(m);
    });
  }

  function renderList(audits) {
    const el = document.getElementById("map-list");
    const cnt = document.getElementById("map-count");
    if (!el) return;
    const list = [...audits].sort((a, b) => (a.City || "").localeCompare(b.City || "", "pl"));
    cnt.textContent = `${list.length} audyt${list.length === 1 ? "" : list.length < 5 ? "y" : "ów"}`;
    el.innerHTML = list.map(a => {
      const color = statusColor(a.AuditStatus);
      const date  = a.AuditDateStart ? String(a.AuditDateStart).substring(0, 10) : "—";
      return `<li class="map-list-item">
        <span class="map-list-dot" style="background:${color}"></span>
        <div class="map-list-body">
          <div class="map-list-title">${a.Title || "—"}</div>
          <div class="map-list-meta">${a.City || "—"} · ${a.Program || "?"} · ${date}</div>
        </div>
        <span class="map-list-status" style="color:${color}">${a.AuditStatus || "?"}</span>
      </li>`;
    }).join("");
  }

  // Nominatim geocoding z kolejką i rate-limiting (1 req/s)
  function scheduleGeocode(cities, onDone) {
    const toFetch = cities.filter(c => !geoCache[cityKey(c)]);
    if (!toFetch.length) { onDone(); return; }
    geocodeQueue = [...toFetch];
    let done = 0;
    const total = toFetch.length;
    const status = document.getElementById("map-geocode-status");

    function next() {
      if (!geocodeQueue.length) { geocoding = false; saveCache(); onDone(); if (status) status.textContent = ""; return; }
      const city = geocodeQueue.shift();
      if (status) status.textContent = `Geokodowanie: ${city} (${++done}/${total})…`;
      fetch(`https://nominatim.openstreetmap.org/search?city=${encodeURIComponent(city)}&country=Poland&format=json&limit=1`, {
        headers: { "Accept-Language": "pl", "User-Agent": "LFAssurance-AuditSystem/1.0" }
      })
      .then(r => r.json())
      .then(data => {
        if (data && data[0]) geoCache[cityKey(city)] = { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), name: data[0].display_name };
        else geoCache[cityKey(city)] = null; // nie znaleziono
        setTimeout(next, 1100); // respektuj limit Nominatim (1 req/s)
      })
      .catch(() => { setTimeout(next, 1100); });
    }
    geocoding = true;
    next();
  }

  const MAP_FILTER_KEYS = ["status", "year", "quarter", "program"];
  const MAP_FILTER_LABELS = { status: "Status", year: "Rok", quarter: "Kwartał", program: "Program" };
  let mapFiltersInited = false;

  function getMapSelectedMulti(key) {
    return [...document.querySelectorAll(`#map-filter-${key}-panel input[type=checkbox]:checked`)].map(cb => cb.value);
  }

  function updateMapBtn(key) {
    const sel = getMapSelectedMulti(key);
    const btn = document.getElementById(`map-filter-${key}-btn`);
    if (!btn) return;
    const label = MAP_FILTER_LABELS[key];
    btn.textContent = sel.length === 0 ? label : sel.length === 1 ? sel[0] : `${label} (${sel.length})`;
    btn.classList.toggle("filter-multi-active", sel.length > 0);
  }

  function getAuditsForMap() {
    const statuses = getMapSelectedMulti("status");
    const years    = getMapSelectedMulti("year");
    const quarters = getMapSelectedMulti("quarter");
    const programs = getMapSelectedMulti("program");
    const all = (typeof allAudits !== "undefined" && Array.isArray(allAudits)) ? allAudits : [];
    return all.filter(a => {
      if (a.AuditorName !== MY_AUDITOR) return false;
      if (statuses.length > 0 && !statuses.includes(a.AuditStatus)) return false;
      if (years.length    > 0 && !years.includes(String(a.Year))) return false;
      if (quarters.length > 0 && !quarters.includes(a.Quarter)) return false;
      if (programs.length > 0 && !programs.some(p => hasProgram(a, p))) return false;
      return true;
    });
  }

  function refresh() {
    if (!map) return;
    const audits = getAuditsForMap();
    renderMarkers(audits);
    renderList(audits);
  }

  function setupMapFilters() {
    if (mapFiltersInited) return;
    mapFiltersInited = true;

    MAP_FILTER_KEYS.forEach(key => {
      const btn   = document.getElementById(`map-filter-${key}-btn`);
      const panel = document.getElementById(`map-filter-${key}-panel`);
      if (!btn || !panel) return;
      btn.addEventListener("click", e => {
        e.stopPropagation();
        MAP_FILTER_KEYS.forEach(k => { if (k !== key) document.getElementById(`map-filter-${k}-panel`)?.classList.add("hidden"); });
        panel.classList.toggle("hidden");
      });
      panel.querySelectorAll("input[type=checkbox]").forEach(cb => {
        cb.addEventListener("change", () => { updateMapBtn(key); refresh(); });
      });
      updateMapBtn(key); // inicjalizuj etykietę (obsługa checked w HTML)
    });

    document.addEventListener("click", e => {
      if (!e.target.closest(".filter-multi-wrap")) {
        MAP_FILTER_KEYS.forEach(key => { document.getElementById(`map-filter-${key}-panel`)?.classList.add("hidden"); });
      }
    }, { capture: false });

    document.getElementById("map-btn-clear")?.addEventListener("click", () => {
      MAP_FILTER_KEYS.forEach(key => {
        document.querySelectorAll(`#map-filter-${key}-panel input[type=checkbox]`).forEach(cb => { cb.checked = false; });
        updateMapBtn(key);
      });
      refresh();
    });
  }

  function render() {
    loadCache();
    initMap();
    setTimeout(() => map.invalidateSize(), 100);
    setupMapFilters();

    const all = (typeof allAudits !== "undefined" && Array.isArray(allAudits)) ? allAudits : [];
    const allMyCities = [...new Set(all.filter(a => a.AuditorName === MY_AUDITOR).map(a => (a.City || "").trim()).filter(Boolean))];

    const audits = getAuditsForMap();
    renderList(audits);
    renderMarkers(audits);

    scheduleGeocode(allMyCities, () => { renderMarkers(getAuditsForMap()); });
  }

  return { render };
})();
window.MapModule = MapModule;

const OpiekaModule = (function () {
  const CHILD = "Szymon";
  const CFG_KEY = "opieka_config_v1";
  const DEFAULT_CFG = { handoverHour: 15, ferieStarts: {} };

  let CFG = loadCfg();
  let currentYear = new Date().getFullYear();
  let currentMonth = new Date().getMonth();
  let currentView = "year";
  let currentWeekStart = (() => {
    const now = new Date();
    const day = (now.getDay() + 6) % 7;
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
  })();
  let inited = false;

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return { ...DEFAULT_CFG };
      const p = JSON.parse(raw);
      return { ...DEFAULT_CFG, ...p, ferieStarts: { ...(p.ferieStarts || {}) } };
    } catch { return { ...DEFAULT_CFG }; }
  }
  function saveCfg() { localStorage.setItem(CFG_KEY, JSON.stringify(CFG)); }

  /* --- daty --- */
  const $ = id => document.getElementById(id);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const setTime = (d, h, mi) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi, 0, 0);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const DNI = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
  const MIES = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
  const MIES_NOM = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
  const pad = n => String(n).padStart(2, "0");
  function fmtDateTime(d) { return `${DNI[d.getDay()]} ${d.getDate()} ${MIES[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function fmtDate(d) { return `${DNI[d.getDay()]} ${d.getDate()} ${MIES[d.getMonth()]} ${d.getFullYear()}`; }

  function isoWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dayNum + 3);
    const ft = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
    const fd = (ft.getUTCDay() + 6) % 7;
    ft.setUTCDate(ft.getUTCDate() - fd + 3);
    return 1 + Math.round((d.getTime() - ft.getTime()) / (7 * 86400000));
  }
  function easterSunday(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
  }
  function custodyWeekStart(dt, hh) {
    const day = (dt.getDay() + 6) % 7;
    let monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - day, hh, 0, 0, 0);
    if (dt < monday) monday = addDays(monday, -7);
    return monday;
  }

  /* --- okresy specjalne (wersja 2) --- */
  function specialPeriodsForYear(Y, cfg) {
    const hh = cfg.handoverHour, list = [];
    const odd = (Y % 2 !== 0), even = (Y % 2 === 0);
    // Boże Narodzenie — lata NIEPARZYSTE: 24.12 10:00 -> 29.12 8:00
    list.push({ label: "Boże Narodzenie", start: new Date(Y, 11, 24, 10, 0), end: new Date(Y, 11, 29, 8, 0), owner: odd ? "father" : "mother" });
    // Sylwester / Nowy Rok — lata PARZYSTE: 29.12 8:00 -> 06.01 (Y+1) 20:00
    list.push({ label: "Sylwester / Nowy Rok", start: new Date(Y, 11, 29, 8, 0), end: new Date(Y + 1, 0, 6, 20, 0), owner: even ? "father" : "mother" });
    // Wielkanoc — lata PARZYSTE
    const easter = easterSunday(Y);
    list.push({ label: "Wielkanoc", start: setTime(addDays(easter, -2), 10, 0), end: setTime(addDays(easter, 1), 20, 0), owner: even ? "father" : "mother" });
    // Wakacje letnie — lata PARZYSTE
    list.push({ label: "Wakacje letnie (lipiec)", start: new Date(Y, 6, 16, 0, 0), end: new Date(Y, 7, 1, 0, 0), owner: even ? "father" : "mother" });
    list.push({ label: "Wakacje letnie (sierpień)", start: new Date(Y, 7, 16, 0, 0), end: new Date(Y, 8, 1, 0, 0), owner: even ? "father" : "mother" });
    // Boże Ciało — lata PARZYSTE (Wielkanoc+60)
    const corpus = addDays(easter, 60);
    list.push({ label: "Boże Ciało", start: setTime(addDays(corpus, -1), hh, 0), end: setTime(addDays(corpus, 4), 8, 0), owner: even ? "father" : "mother" });
    // Długi weekend majowy — lata NIEPARZYSTE
    {
      let first = new Date(Y, 4, 1), last = new Date(Y, 4, 3);
      for (;;) { const p = addDays(first, -1); const wd = p.getDay(); if (wd === 0 || wd === 6) first = p; else break; }
      for (;;) { const n = addDays(last, 1); const wd = n.getDay(); if (wd === 0 || wd === 6) last = n; else break; }
      list.push({ label: "Długi weekend majowy", start: setTime(first, 0, 0), end: setTime(addDays(last, 1), 0, 0), owner: odd ? "father" : "mother" });
    }
    // Ferie zimowe — lata PARZYSTE, 2. tydzień: piątek -> kolejny piątek 10:00
    const fs = cfg.ferieStarts && cfg.ferieStarts[String(Y)];
    if (fs) {
      const start = new Date(fs + "T00:00:00");
      if (!isNaN(start)) {
        const friWk1 = addDays(start, 4);
        list.push({ label: "Ferie zimowe (2. tydzień)", start: setTime(friWk1, hh, 0), end: setTime(addDays(friWk1, 7), 10, 0), owner: even ? "father" : "mother" });
      }
    }
    return list;
  }

  function ownerAt(dt, cfg) {
    const yrs = [dt.getFullYear() - 1, dt.getFullYear(), dt.getFullYear() + 1];
    let sp = [];
    yrs.forEach(y => { sp = sp.concat(specialPeriodsForYear(y, cfg)); });
    for (const p of sp) if (dt >= p.start && dt < p.end) return { owner: p.owner, reason: p.label, special: true };
    const monday = custodyWeekStart(dt, cfg.handoverHour);
    const wk = isoWeek(monday);
    const owner = (wk % 2 !== 0) ? "father" : "mother";
    return { owner, reason: owner === "father" ? `Tydzień nieparzysty (${wk})` : `Tydzień parzysty (${wk})`, special: false };
  }

  function fatherIntervals(rangeStart, rangeEnd, cfg) {
    const bset = new Set();
    for (let y = rangeStart.getFullYear() - 1; y <= rangeEnd.getFullYear() + 1; y++)
      specialPeriodsForYear(y, cfg).forEach(p => { bset.add(+p.start); bset.add(+p.end); });
    let m = custodyWeekStart(rangeStart, cfg.handoverHour);
    while (m <= rangeEnd) { bset.add(+m); m = addDays(m, 7); }
    bset.add(+rangeStart); bset.add(+rangeEnd);
    const bounds = [...bset].filter(t => t >= +rangeStart && t <= +rangeEnd).sort((a, b) => a - b);
    const raw = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const s = new Date(bounds[i]), e = new Date(bounds[i + 1]);
      if (e <= s) continue;
      const info = ownerAt(new Date((bounds[i] + bounds[i + 1]) / 2), cfg);
      if (info.owner === "father") raw.push({ start: s, end: e, reason: info.reason, special: info.special });
    }
    const merged = [];
    for (const iv of raw) {
      const last = merged[merged.length - 1];
      if (last && +last.end === +iv.start) { last.end = iv.end; if (iv.special && !last.special) { last.reason = iv.reason; last.special = true; } }
      else merged.push({ ...iv });
    }
    return merged;
  }

  /* --- render --- */
  function renderToday() {
    const now = new Date(), info = ownerAt(now, CFG), box = $("op-today");
    const isF = info.owner === "father";
    box.className = "op-today " + (isF ? "is-father" : "is-other");
    const ivs = fatherIntervals(addDays(now, -2), addDays(now, 400), CFG);
    let nextTxt = "—";
    if (isF) { const cur = ivs.find(iv => now >= iv.start && now < iv.end); if (cur) nextTxt = `Koniec opieki ojca: ${fmtDateTime(cur.end)}`; }
    else { const nx = ivs.find(iv => iv.start > now); if (nx) nextTxt = `Następne przejęcie przez ojca: ${fmtDateTime(nx.start)}`; }
    box.innerHTML =
      `<div class="op-today-main"><span class="op-today-who">${isF ? `Dziś ${CHILD} jest u OJCA` : `Dziś ${CHILD} nie jest u ojca`}</span>` +
      `<span class="op-today-reason">${info.reason}${info.special ? " · okres specjalny" : ""}</span></div>` +
      `<div class="op-today-next">${nextTxt}</div>`;
  }

  // mapa "YYYY-MM-DD" -> [audyty Rzeźnik Michał tego dnia] (z globalnego allAudits)
  function auditsByDayMap() {
    const map = {};
    try {
      const list = (typeof allAudits !== "undefined" && Array.isArray(allAudits)) ? allAudits : [];
      list.forEach(a => {
        if (a.AuditorName !== MY_AUDITOR || !a.AuditDateStart) return;
        const key = String(a.AuditDateStart).substring(0, 10);
        (map[key] = map[key] || []).push(a);
      });
    } catch {}
    return map;
  }

  function updateLabel() {
    const lbl = $("op-year-label");
    if (currentView === "year") {
      lbl.textContent = currentYear;
    } else if (currentView === "month") {
      lbl.textContent = `${MIES_NOM[currentMonth]} ${currentYear}`;
    } else {
      const end = addDays(currentWeekStart, 6);
      const wk = isoWeek(currentWeekStart);
      const fmtS = d => `${d.getDate()} ${MIES[d.getMonth()].substring(0, 3)}`;
      lbl.textContent = `Tydz. ${wk} · ${fmtS(currentWeekStart)}–${fmtS(end)} ${end.getFullYear()}`;
    }
  }

  function renderCalendar() {
    updateLabel();
    if (currentView === "year") renderYearView();
    else if (currentView === "month") renderMonthView();
    else renderWeekView();
  }

  function renderYearView() {
    const wrap = $("op-calendar"); wrap.className = "op-calendar op-calendar-year"; wrap.innerHTML = "";
    const today = new Date();
    const auditsMap = auditsByDayMap();
    for (let mo = 0; mo < 12; mo++) {
      const card = document.createElement("div"); card.className = "op-month";
      const h = document.createElement("h4"); h.textContent = MIES_NOM[mo]; card.appendChild(h);
      const grid = document.createElement("div"); grid.className = "op-month-grid";
      ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"].forEach(d => { const c = document.createElement("div"); c.className = "op-dow"; c.textContent = d; grid.appendChild(c); });
      const first = new Date(currentYear, mo, 1), lead = (first.getDay() + 6) % 7;
      for (let i = 0; i < lead; i++) grid.appendChild(document.createElement("div"));
      const dim = new Date(currentYear, mo + 1, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        const cell = document.createElement("div"); cell.className = "op-day";
        const dd = new Date(currentYear, mo, d);
        const iN = ownerAt(setTime(dd, 21, 0), CFG), iM = ownerAt(setTime(dd, 10, 0), CFG);
        const fN = iN.owner === "father", fM = iM.owner === "father";
        if (fN) cell.classList.add("father");
        if (fN !== fM) cell.classList.add("handover");
        if (sameDay(dd, today)) cell.classList.add("is-today");
        if (iN.special && fN) cell.classList.add("special");
        cell.textContent = d;
        let tt = `${fmtDate(dd)}\n${iN.reason}` + (fN ? "\n→ opieka ojca" : "\n→ poza opieką ojca");
        const key = `${currentYear}-${pad(mo + 1)}-${pad(d)}`;
        const dayAudits = auditsMap[key];
        if (dayAudits && dayAudits.length) {
          cell.classList.add("has-audit");
          if (fN) cell.classList.add("conflict");
          const dot = document.createElement("span"); dot.className = "op-audit-dot"; cell.appendChild(dot);
          tt += `\n\n📋 Audyt(y) tego dnia:\n` + dayAudits.map(a => `• ${a.Title || "—"} (${a.Program || "?"})`).join("\n");
          if (fN) tt += `\n⚠ Kolizja z opieką nad Szymonem`;
        }
        cell.title = tt;
        grid.appendChild(cell);
      }
      card.appendChild(grid); wrap.appendChild(card);
    }
  }

  function renderMonthView() {
    const wrap = $("op-calendar"); wrap.className = "op-calendar op-calendar-month"; wrap.innerHTML = "";
    const today = new Date();
    const auditsMap = auditsByDayMap();
    const cont = document.createElement("div"); cont.className = "op-month-large";

    // Header row with day names
    const hdrRow = document.createElement("div"); hdrRow.className = "op-month-large-header";
    ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"].forEach(d => {
      const h = document.createElement("div"); h.className = "op-dow-large"; h.textContent = d; hdrRow.appendChild(h);
    });
    cont.appendChild(hdrRow);

    const grid = document.createElement("div"); grid.className = "op-month-large-grid";
    const first = new Date(currentYear, currentMonth, 1);
    const lead = (first.getDay() + 6) % 7;
    const dim = new Date(currentYear, currentMonth + 1, 0).getDate();

    for (let i = 0; i < lead; i++) {
      const emp = document.createElement("div"); emp.className = "op-day-large op-day-empty"; grid.appendChild(emp);
    }
    for (let d = 1; d <= dim; d++) {
      const cell = document.createElement("div"); cell.className = "op-day-large";
      const dd = new Date(currentYear, currentMonth, d);
      const iN = ownerAt(setTime(dd, 21, 0), CFG), iM = ownerAt(setTime(dd, 10, 0), CFG);
      const fN = iN.owner === "father", fM = iM.owner === "father";
      if (fN) cell.classList.add("father");
      if (fN !== fM) cell.classList.add("handover");
      if (sameDay(dd, today)) cell.classList.add("is-today");
      if (iN.special && fN) cell.classList.add("special");

      const num = document.createElement("div"); num.className = "op-day-large-num"; num.textContent = d; num.dataset.dow = ["Pn","Wt","Śr","Cz","Pt","So","Nd"][(dd.getDay()+6)%7]; cell.appendChild(num);
      if (fN) {
        const st = document.createElement("div"); st.className = "op-day-large-status";
        st.textContent = iN.special ? "★ Specjalny" : "Ojciec"; cell.appendChild(st);
      }
      if (fN !== fM) {
        const ho = document.createElement("div"); ho.className = "op-day-large-ho";
        ho.textContent = fM ? "← powrót" : "→ przejęcie"; cell.appendChild(ho);
      }
      const key = `${currentYear}-${pad(currentMonth + 1)}-${pad(d)}`;
      const dayAudits = auditsMap[key];
      if (dayAudits && dayAudits.length) {
        cell.classList.add("has-audit"); if (fN) cell.classList.add("conflict");
        dayAudits.slice(0, 2).forEach(a => {
          const au = document.createElement("div"); au.className = "op-day-large-audit";
          au.textContent = `📋 ${a.Title || "Audyt"}`; cell.appendChild(au);
        });
      }
      let tt = `${fmtDate(dd)}\n${iN.reason}` + (fN ? "\n→ opieka ojca" : "\n→ poza opieką ojca");
      if (dayAudits && dayAudits.length) { tt += `\n\n📋 Audyt(y):\n` + dayAudits.map(a => `• ${a.Title || "—"} (${a.Program || "?"})`).join("\n"); if (fN) tt += `\n⚠ Kolizja`; }
      cell.title = tt;
      grid.appendChild(cell);
    }
    cont.appendChild(grid); wrap.appendChild(cont);
  }

  function renderWeekView() {
    const wrap = $("op-calendar"); wrap.className = "op-calendar op-calendar-week"; wrap.innerHTML = "";
    const today = new Date();
    const auditsMap = auditsByDayMap();
    const DOW_FULL = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
    const grid = document.createElement("div"); grid.className = "op-week-grid";

    for (let i = 0; i < 7; i++) {
      const dd = addDays(currentWeekStart, i);
      const col = document.createElement("div"); col.className = "op-week-col";
      const iN = ownerAt(setTime(dd, 21, 0), CFG), iM = ownerAt(setTime(dd, 10, 0), CFG);
      const fN = iN.owner === "father", fM = iM.owner === "father";
      if (fN) col.classList.add("father");
      if (fN !== fM) col.classList.add("handover");
      if (sameDay(dd, today)) col.classList.add("is-today");
      if (iN.special && fN) col.classList.add("special");

      const hdr = document.createElement("div"); hdr.className = "op-week-col-hdr";
      hdr.innerHTML = `<span class="op-week-dow">${DOW_FULL[i]}</span><span class="op-week-date">${dd.getDate()} ${MIES[dd.getMonth()]}</span>`;
      col.appendChild(hdr);

      const body = document.createElement("div"); body.className = "op-week-col-body";
      const cust = document.createElement("div"); cust.className = "op-week-custody" + (fN ? " father" : "");
      cust.innerHTML = fN
        ? `<strong>${iN.special ? "★ Specjalny" : "🏠 Ojciec"}</strong><small>${iN.reason}</small>`
        : `<small>${iN.reason}</small>`;
      body.appendChild(cust);

      if (fN !== fM) {
        const hoEl = document.createElement("div"); hoEl.className = "op-week-ho";
        hoEl.textContent = fM ? `← powrót ~${CFG.handoverHour}:00` : `→ przejęcie ~${CFG.handoverHour}:00`;
        body.appendChild(hoEl);
      }

      const key = `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}`;
      const dayAudits = auditsMap[key];
      if (dayAudits && dayAudits.length) {
        col.classList.add("has-audit"); if (fN) col.classList.add("conflict");
        dayAudits.forEach(a => {
          const au = document.createElement("div"); au.className = "op-week-audit" + (fN ? " conflict" : "");
          au.textContent = `📋 ${a.Title || "Audyt"} (${a.Program || "?"})`; body.appendChild(au);
        });
      }
      col.appendChild(body); grid.appendChild(col);
    }
    wrap.appendChild(grid);
  }

  function renderHandovers() {
    const now = new Date(), ivs = fatherIntervals(addDays(now, -1), addDays(now, 200), CFG), ev = [];
    ivs.forEach(iv => { if (iv.start >= now) ev.push({ t: iv.start, type: "start", reason: iv.reason }); if (iv.end >= now) ev.push({ t: iv.end, type: "end", reason: iv.reason }); });
    ev.sort((a, b) => a.t - b.t);
    const list = $("op-handovers"); list.innerHTML = "";
    if (!ev.length) { list.innerHTML = '<li class="op-muted">Brak nadchodzących zdarzeń.</li>'; return; }
    ev.slice(0, 12).forEach(e => {
      const li = document.createElement("li"); li.className = "op-ho " + e.type;
      li.innerHTML = `<span class="op-ho-icon">${e.type === "start" ? "→" : "←"}</span>` +
        `<span class="op-ho-text"><strong>${e.type === "start" ? "Przejęcie przez ojca" : "Powrót do matki"}</strong>` +
        `<span class="op-ho-reason">${e.reason}</span></span><span class="op-ho-date">${fmtDateTime(e.t)}</span>`;
      list.appendChild(li);
    });
  }

  function renderSettings() {
    $("op-set-hour").value = CFG.handoverHour;
    const box = $("op-ferie-list"); box.innerHTML = "";
    [currentYear - 1, currentYear, currentYear + 1, currentYear + 2].forEach(y => {
      const row = document.createElement("div"); row.className = "op-ferie-row";
      const lbl = document.createElement("label"); lbl.textContent = `Ferie ${y} — poniedziałek startu:`;
      const inp = document.createElement("input"); inp.type = "date"; inp.value = CFG.ferieStarts[String(y)] || "";
      inp.addEventListener("change", () => {
        if (inp.value) CFG.ferieStarts[String(y)] = inp.value; else delete CFG.ferieStarts[String(y)];
        saveCfg(); refreshAll();
      });
      row.appendChild(lbl); row.appendChild(inp); box.appendChild(row);
    });
  }

  function icsStamp(d) { return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`; }
  function exportICS() {
    const ivs = fatherIntervals(new Date(currentYear, 0, 1, 0, 0), new Date(currentYear + 1, 0, 7, 0, 0), CFG);
    const now = new Date();
    const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LogisticFit//Opieka Szymon//PL", "CALSCALE:GREGORIAN"];
    ivs.forEach((iv, idx) => {
      out.push("BEGIN:VEVENT", `UID:opieka-${currentYear}-${idx}@logisticfit`, `DTSTAMP:${icsStamp(now)}`,
        `DTSTART:${icsStamp(iv.start)}`, `DTEND:${icsStamp(iv.end)}`,
        `SUMMARY:Opieka ojca — ${CHILD}`, `DESCRIPTION:${iv.reason}`, "END:VEVENT");
    });
    out.push("END:VCALENDAR");
    const blob = new Blob([out.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `Opieka_${CHILD}_${currentYear}.ics`; a.click(); URL.revokeObjectURL(a.href);
  }

  function refreshAll() { renderToday(); renderCalendar(); renderHandovers(); }

  /* --- API dla planowania audytów: czy dany dzień to dzień opieki ojca --- */
  /* Tryb "cały dzień zajęty": dzień liczy się jako opieka, jeśli ojciec ma Szymona
     w jakimkolwiek momencie tej doby. */
  function dayInfo(dateInput) {
    const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
    if (isNaN(d)) return { father: false, reason: "" };
    const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
    const ivs = fatherIntervals(day0, addDays(day0, 1), CFG);
    if (!ivs.length) return { father: false, reason: "" };
    return { father: true, reason: ivs[0].reason, special: !!ivs[0].special };
  }

  function setup() {
    // View switcher
    ["year", "month", "week"].forEach(v => {
      $(`op-view-${v}`).addEventListener("click", () => {
        // Sync state when switching views
        if (v === "month" && currentView === "week") {
          currentYear = currentWeekStart.getFullYear();
          currentMonth = currentWeekStart.getMonth();
        } else if (v === "week" && currentView === "month") {
          const first = new Date(currentYear, currentMonth, 1);
          const day = (first.getDay() + 6) % 7;
          currentWeekStart = new Date(first.getFullYear(), first.getMonth(), first.getDate() - day);
        } else if (v === "week" && currentView === "year") {
          const now = new Date();
          const day = (now.getDay() + 6) % 7;
          currentWeekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
          currentYear = currentWeekStart.getFullYear();
        }
        currentView = v;
        document.querySelectorAll(".op-view-btn").forEach(b => b.classList.remove("active"));
        $(`op-view-${v}`).classList.add("active");
        refreshAll();
      });
    });

    // Prev / Next navigation — context-aware
    $("op-prev-year").addEventListener("click", () => {
      if (currentView === "year") { currentYear--; renderSettings(); }
      else if (currentView === "month") {
        currentMonth--; if (currentMonth < 0) { currentMonth = 11; currentYear--; renderSettings(); }
      } else {
        currentWeekStart = addDays(currentWeekStart, -7);
        currentYear = currentWeekStart.getFullYear();
      }
      refreshAll();
    });
    $("op-next-year").addEventListener("click", () => {
      if (currentView === "year") { currentYear++; renderSettings(); }
      else if (currentView === "month") {
        currentMonth++; if (currentMonth > 11) { currentMonth = 0; currentYear++; renderSettings(); }
      } else {
        currentWeekStart = addDays(currentWeekStart, 7);
        currentYear = currentWeekStart.getFullYear();
      }
      refreshAll();
    });

    $("op-btn-ics").addEventListener("click", exportICS);
    $("op-btn-settings").addEventListener("click", () => $("op-settings").classList.toggle("hidden"));
    $("op-set-hour").addEventListener("change", e => {
      const v = parseInt(e.target.value, 10);
      if (!isNaN(v) && v >= 0 && v <= 23) { CFG.handoverHour = v; saveCfg(); refreshAll(); }
    });
  }

  function render() {
    if (!inited) { setup(); renderSettings(); inited = true; }
    refreshAll();
  }

  return { render, dayInfo };
})();
window.OpiekaModule = OpiekaModule;

// ============================================================
// KALENDARZ AUDYTÓW — przegląd terminów CUC/SGS + wolne dni
// Jeden kalendarz, kolor = jednostka; wolny dzień = dzień roboczy
// bez audytu, bez opieki, bez święta. Widoki: miesiąc/tydzień/rok.
// ============================================================
const AuditCalModule = (function () {
  let inited = false;
  let view = "month";                 // month | week | year
  let bodyFilter = "all";             // all | CUC | SGS
  let outlookOn = true;               // nakładka wydarzeń z Outlooka
  let outlookMap = {};                // klucz dnia → [wydarzenia Outlook]
  let outlookRangeKey = null;         // zakres już pobrany/w toku (anty-dubel)
  const now0 = new Date();
  let curY = now0.getFullYear();
  let curM = now0.getMonth();
  let curWeekStart = mondayOf(now0);

  const $ = id => document.getElementById(id);
  const MIES = ["stycznia","lutego","marca","kwietnia","maja","czerwca","lipca","sierpnia","września","października","listopada","grudnia"];
  const MIES_NOM = ["Styczeń","Luty","Marzec","Kwiecień","Maj","Czerwiec","Lipiec","Sierpień","Wrzesień","Październik","Listopad","Grudzień"];
  const DOW = ["Pn","Wt","Śr","Cz","Pt","So","Nd"];
  const DOW_FULL = ["Poniedziałek","Wtorek","Środa","Czwartek","Piątek","Sobota","Niedziela"];

  const pad = n => String(n).padStart(2, "0");
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const sameDay = (a, b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
  const fmtDate = d => d.toLocaleDateString("pl-PL");
  function mondayOf(d) { const day = (d.getDay()+6)%7; return new Date(d.getFullYear(), d.getMonth(), d.getDate()-day); }

  // Wielkanoc (algorytm anonimowy gregoriański) → święta ruchome PL
  function easter(y) {
    const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),
      g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,
      l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),
      mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;
    return new Date(y, mo-1, da);
  }
  const _holCache = {};
  function holidays(y) {
    if (_holCache[y]) return _holCache[y];
    const set = new Set();
    ["01-01","01-06","05-01","05-03","08-15","11-01","11-11","12-25","12-26"].forEach(md => set.add(`${y}-${md}`));
    const e = easter(y);
    set.add(keyOf(e));               // Niedziela Wielkanocna
    set.add(keyOf(addDays(e, 1)));   // Poniedziałek Wielkanocny
    set.add(keyOf(addDays(e, 49)));  // Zielone Świątki
    set.add(keyOf(addDays(e, 60)));  // Boże Ciało
    _holCache[y] = set;
    return set;
  }

  const bodyOf = a => bodyKey(a);
  const ceilDays = a => Math.max(1, Math.ceil(parseFloat(a.AuditDays) || 1));

  // Mapa: klucz dnia → [{a, cont}]; audyt rozciągnięty na AuditDays dni (mój audytor)
  function dayMap() {
    const map = {};
    const list = (typeof allAudits !== "undefined" && Array.isArray(allAudits)) ? allAudits : [];
    list.forEach(a => {
      if (a.AuditorName !== MY_AUDITOR || !a.AuditDateStart || a.AuditStatus === "REJECTED") return;   // odwołany audyt zwalnia dzień
      const start = new Date(String(a.AuditDateStart).substring(0,10) + "T12:00:00");
      const n = ceilDays(a);
      for (let i = 0; i < n; i++) (map[keyOf(addDays(start, i))] ||= []).push({ a, cont: i > 0 });
    });
    return map;
  }
  const filtered = arr => (arr || []).filter(x => bodyFilter === "all" || bodyOf(x.a) === bodyFilter);

  function custodyAt(date) {
    try { return !!(window.OpiekaModule && OpiekaModule.dayInfo && OpiekaModule.dayInfo(date).father); }
    catch { return false; }
  }

  // Klasyfikacja dnia (niezależna od filtra jednostki dla wolne/zajęte)
  function classify(date, allDayAudits) {
    const dow = date.getDay();
    const isWeekend = (dow === 0 || dow === 6);
    const isHol = holidays(date.getFullYear()).has(keyOf(date));
    const custody = custodyAt(date);
    const hasAny = !!(allDayAudits && allDayAudits.length);
    const ext = outlookOn ? (outlookMap[keyOf(date)] || null) : null;
    const extBusy = !!(ext && ext.length);
    // Wolny = dzień roboczy bez audytu, bez opieki, bez święta i bez spotkania z Outlooka
    const free = !isWeekend && !isHol && !custody && !hasAny && !extBusy;
    return { isWeekend, isHol, custody, hasAny, ext, extBusy, free };
  }

  function chipEl(item, small) {
    const a = item.a, b = bodyOf(a);
    const el = document.createElement("div");
    el.className = "ac-chip " + bodyCls(a) + (item.cont ? " cont" : "");
    el.textContent = (item.cont ? "↳ " : "") + (a.Title || "Audyt") + (small ? "" : ` · ${a.Program || "?"}`);
    el.title = `${a.Title || "—"} (${b} · ${a.Program || "?"})\nStatus: ${a.AuditStatus || "—"}${a.City ? "\n" + a.City : ""}`;
    el.onclick = (ev) => { ev.stopPropagation(); try { openModal(a.Id); } catch {} };
    return el;
  }

  function extChipEl(ev, small) {
    const el = document.createElement("div");
    el.className = "ac-chip ext";
    const subj = ev.subject || "(bez tytułu)";
    let timeLbl = "";
    if (!ev.isAllDay && ev.start && ev.start.dateTime) {
      const t = new Date(ev.start.dateTime);
      if (!isNaN(t)) timeLbl = pad(t.getHours()) + ":" + pad(t.getMinutes()) + " ";
    }
    el.textContent = "📆 " + timeLbl + subj;
    el.title = `Outlook: ${subj}` + (ev.isAllDay ? "\n(cały dzień)" : (timeLbl ? `\n${timeLbl.trim()}` : ""));
    return el;
  }

  // Rozłóż wydarzenie Outlook na dni które obejmuje
  function spreadExt(map, ev) {
    if (!ev.start || !ev.end || !ev.start.dateTime || !ev.end.dateTime) return;
    const st = new Date(ev.start.dateTime), en = new Date(ev.end.dateTime);
    if (isNaN(st) || isNaN(en)) return;
    let d = new Date(st.getFullYear(), st.getMonth(), st.getDate());
    const last = new Date(en.getFullYear(), en.getMonth(), en.getDate());
    if (ev.isAllDay) last.setDate(last.getDate() - 1); // Graph: koniec all-day jest wyłączający
    let guard = 0;
    while (d <= last && guard++ < 400) { (map[keyOf(d)] ||= []).push(ev); d = addDays(d, 1); }
  }

  // Pobierz wydarzenia z kalendarza Outlook (Graph) dla widocznego zakresu
  async function fetchOutlook(startD, endD) {
    let token;
    try { token = await getGraphToken(); } catch { return null; }
    if (!token) return null;
    const s = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate()).toISOString();
    const e = new Date(endD.getFullYear(), endD.getMonth(), endD.getDate() + 1).toISOString();
    let url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${s}&endDateTime=${e}` +
      `&$select=subject,start,end,isAllDay,showAs&$top=200&$orderby=start/dateTime`;
    const map = {};
    try {
      let guard = 0;
      while (url && guard++ < 10) {
        const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="Europe/Warsaw"' } });
        if (!r.ok) break;
        const data = await r.json();
        (data.value || []).forEach(ev => { if (ev.showAs !== "free") spreadExt(map, ev); });
        url = data["@odata.nextLink"] || null;
      }
    } catch { return null; }
    return map;
  }

  function visibleRange() {
    if (view === "year") return [new Date(curY, 0, 1), new Date(curY, 11, 31)];
    if (view === "week")  return [curWeekStart, addDays(curWeekStart, 6)];
    return [new Date(curY, curM, 1), new Date(curY, curM + 1, 0)];
  }

  function maybeLoadOutlook() {
    if (!outlookOn) return;
    const [rs, re] = visibleRange();
    const rk = keyOf(rs) + "_" + keyOf(re);
    if (rk === outlookRangeKey) return; // już mamy / w toku
    outlookRangeKey = rk;
    fetchOutlook(rs, re).then(map => { if (map) { outlookMap = map; renderCal(); } });
  }

  // ---------- widok MIESIĄC ----------
  function renderMonth() {
    const wrap = $("ac-calendar"); wrap.className = "op-calendar op-calendar-month"; wrap.innerHTML = "";
    const map = dayMap(); const today = new Date();
    const cont = document.createElement("div"); cont.className = "op-month-large";
    const hdr = document.createElement("div"); hdr.className = "op-month-large-header";
    DOW.forEach(d => { const h = document.createElement("div"); h.className = "op-dow-large"; h.textContent = d; hdr.appendChild(h); });
    cont.appendChild(hdr);
    const grid = document.createElement("div"); grid.className = "op-month-large-grid";
    const first = new Date(curY, curM, 1), lead = (first.getDay()+6)%7;
    const dim = new Date(curY, curM+1, 0).getDate();
    for (let i = 0; i < lead; i++) { const e = document.createElement("div"); e.className = "op-day-large op-day-empty"; grid.appendChild(e); }
    for (let d = 1; d <= dim; d++) {
      const dd = new Date(curY, curM, d);
      const all = map[keyOf(dd)]; const cl = classify(dd, all);
      const cell = document.createElement("div"); cell.className = "op-day-large";
      if (cl.free) cell.classList.add("ac-free");
      else if (cl.isWeekend || cl.isHol) cell.classList.add("ac-off");
      if (cl.custody) cell.classList.add("ac-custody");
      if (cl.hasAny && cl.custody) cell.classList.add("ac-conflict");
      if (sameDay(dd, today)) cell.classList.add("is-today");

      const top = document.createElement("div"); top.className = "ac-day-top";
      const num = document.createElement("div"); num.className = "op-day-large-num"; num.textContent = d; num.dataset.dow = DOW[(dd.getDay()+6)%7]; top.appendChild(num);
      if (cl.custody) { const m = document.createElement("span"); m.className = "ac-custody-mark"; m.textContent = "👨‍👦"; top.appendChild(m); }
      cell.appendChild(top);

      if (cl.free) { const t = document.createElement("div"); t.className = "ac-free-tag"; t.textContent = "wolny"; cell.appendChild(t); }
      else if (cl.isHol) { const t = document.createElement("div"); t.className = "ac-off-tag"; t.textContent = "święto"; cell.appendChild(t); }

      const chips = filtered(all);
      chips.slice(0, 3).forEach(it => cell.appendChild(chipEl(it, false)));
      if (chips.length > 3) { const more = document.createElement("div"); more.className = "ac-more"; more.textContent = `+${chips.length-3} więcej`; cell.appendChild(more); }
      // Nakładka Outlook
      const ext = cl.ext || [];
      ext.slice(0, 2).forEach(ev => cell.appendChild(extChipEl(ev, false)));
      if (ext.length > 2) { const more = document.createElement("div"); more.className = "ac-more"; more.textContent = `+${ext.length-2} z Outlooka`; cell.appendChild(more); }
      grid.appendChild(cell);
    }
    cont.appendChild(grid); wrap.appendChild(cont);
  }

  // ---------- widok TYDZIEŃ ----------
  function renderWeek() {
    const wrap = $("ac-calendar"); wrap.className = "op-calendar op-calendar-week"; wrap.innerHTML = "";
    const map = dayMap(); const today = new Date();
    const grid = document.createElement("div"); grid.className = "op-week-grid";
    for (let i = 0; i < 7; i++) {
      const dd = addDays(curWeekStart, i);
      const all = map[keyOf(dd)]; const cl = classify(dd, all);
      const col = document.createElement("div"); col.className = "op-week-col";
      if (cl.free) col.classList.add("ac-free");
      else if (cl.isWeekend || cl.isHol) col.classList.add("ac-off");
      if (cl.custody) col.classList.add("ac-custody");
      if (cl.hasAny && cl.custody) col.classList.add("ac-conflict");
      if (sameDay(dd, today)) col.classList.add("is-today");

      const h = document.createElement("div"); h.className = "op-week-col-hdr";
      h.innerHTML = `<span class="op-week-dow">${DOW_FULL[i]}</span><span class="op-week-date">${dd.getDate()} ${MIES[dd.getMonth()]}</span>`;
      col.appendChild(h);
      const body = document.createElement("div"); body.className = "op-week-col-body";
      if (cl.custody) { const c = document.createElement("div"); c.className = "ac-week-custody"; c.textContent = "👨‍👦 Opieka nad Szymonem"; body.appendChild(c); }
      if (cl.isHol) { const c = document.createElement("div"); c.className = "ac-off-tag"; c.textContent = "Święto"; body.appendChild(c); }
      const chips = filtered(all);
      if (chips.length) chips.forEach(it => body.appendChild(chipEl(it, false)));
      (cl.ext || []).forEach(ev => body.appendChild(extChipEl(ev, false)));
      if (!chips.length && !(cl.ext || []).length && cl.free) { const f = document.createElement("div"); f.className = "ac-free-tag big"; f.textContent = "✓ wolny dzień"; body.appendChild(f); }
      col.appendChild(body); grid.appendChild(col);
    }
    wrap.appendChild(grid);
  }

  // ---------- widok ROK ----------
  function renderYear() {
    const wrap = $("ac-calendar"); wrap.className = "op-calendar op-calendar-year"; wrap.innerHTML = "";
    const map = dayMap(); const today = new Date();
    for (let mo = 0; mo < 12; mo++) {
      const card = document.createElement("div"); card.className = "op-month";
      const h = document.createElement("h4"); h.textContent = MIES_NOM[mo]; card.appendChild(h);
      const grid = document.createElement("div"); grid.className = "op-month-grid";
      DOW.forEach(d => { const c = document.createElement("div"); c.className = "op-dow"; c.textContent = d; grid.appendChild(c); });
      const first = new Date(curY, mo, 1), lead = (first.getDay()+6)%7;
      for (let i = 0; i < lead; i++) grid.appendChild(document.createElement("div"));
      const dim = new Date(curY, mo+1, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        const dd = new Date(curY, mo, d);
        const all = map[keyOf(dd)]; const cl = classify(dd, all);
        const cell = document.createElement("div"); cell.className = "op-day";
        if (cl.free) cell.classList.add("ac-free");
        else if (cl.isWeekend || cl.isHol) cell.classList.add("ac-off");
        if (cl.custody) cell.classList.add("ac-custody");
        if (sameDay(dd, today)) cell.classList.add("is-today");
        cell.textContent = d;
        const chips = filtered(all);
        if (chips.length) {
          const kinds = [...new Set(chips.map(it => bodyOf(it.a)))];
          // Cała komórka podświetlona kolorem podmiotu — dużo lepiej widoczne niż kropka
          cell.classList.add(kinds.length > 1 ? "ac-has-both" : "ac-has-" + BODY_INFO[kinds[0]].cls);
          if (cl.custody) cell.classList.add("ac-conflict");
          cell.title = `${fmtDate(dd)}\n` + chips.map(it => `• ${it.a.Title || "—"} (${bodyOf(it.a)})`).join("\n");
        } else {
          if (cl.extBusy) cell.classList.add("ac-ext"); // zajęty przez Outlook (bez audytu)
          const extNames = (cl.ext || []).map(e => `📆 ${e.subject || "(bez tytułu)"}`).join("\n");
          cell.title = fmtDate(dd) + (cl.extBusy ? "\n" + extNames : cl.free ? "\n✓ wolny" : cl.custody ? "\n👨‍👦 opieka" : "");
        }
        grid.appendChild(cell);
      }
      card.appendChild(grid); wrap.appendChild(card);
    }
  }

  function updateLabel() {
    const lbl = $("ac-label");
    if (view === "year") lbl.textContent = curY;
    else if (view === "month") lbl.textContent = `${MIES_NOM[curM]} ${curY}`;
    else { const end = addDays(curWeekStart, 6); const f = d => `${d.getDate()} ${MIES[d.getMonth()].substring(0,3)}`; lbl.textContent = `${f(curWeekStart)}–${f(end)} ${end.getFullYear()}`; }
  }

  function renderCal() {
    updateLabel();
    maybeLoadOutlook();
    if (view === "year") renderYear();
    else if (view === "week") renderWeek();
    else renderMonth();
  }

  function setView(v) {
    if (v === "week" && view !== "week") curWeekStart = mondayOf(view === "month" ? new Date(curY, curM, 1) : new Date());
    if (v === "month" && view === "week") { curY = curWeekStart.getFullYear(); curM = curWeekStart.getMonth(); }
    view = v;
    ["month","week","year"].forEach(x => $(`ac-view-${x}`).classList.toggle("active", x === v));
    renderCal();
  }
  function setBody(b) {
    bodyFilter = (b === "all") ? "all" : b.toUpperCase(); // "CUC" / "SGS" / "LF"
    ["all","cuc","sgs","lf"].forEach(x => { const el = $(`ac-body-${x}`); if (el) el.classList.toggle("active", x === b); });
    renderCal();
  }
  function step(dir) {
    if (view === "year") curY += dir;
    else if (view === "month") { curM += dir; if (curM < 0) { curM = 11; curY--; } else if (curM > 11) { curM = 0; curY++; } }
    else curWeekStart = addDays(curWeekStart, dir * 7);
    renderCal();
  }

  function setup() {
    $("ac-view-month").onclick = () => setView("month");
    $("ac-view-week").onclick  = () => setView("week");
    $("ac-view-year").onclick  = () => setView("year");
    $("ac-body-all").onclick = () => setBody("all");
    $("ac-body-cuc").onclick = () => setBody("cuc");
    $("ac-body-sgs").onclick = () => setBody("sgs");
    { const lfb = $("ac-body-lf"); if (lfb) lfb.onclick = () => setBody("lf"); }
    $("ac-prev").onclick = () => step(-1);
    $("ac-next").onclick = () => step(1);
    const ot = $("ac-outlook-toggle");
    if (ot) ot.onclick = () => {
      outlookOn = !outlookOn;
      ot.classList.toggle("active", outlookOn);
      outlookRangeKey = null; // wymuś ponowne pobranie/odświeżenie
      if (!outlookOn) outlookMap = {};
      renderCal();
    };
  }
  function render() { if (!inited) { setup(); inited = true; } renderCal(); }

  return { render };
})();
window.AuditCalModule = AuditCalModule;

// ============================================================
// BOCZNY KALENDARZYK (widok Audyty) — podgląd dni + filtr dnia
// Klik dnia filtruje tabelę do tego dnia (calDayFilter).
// ============================================================
const SideCalModule = (function () {
  let inited = false, collapsed = false;
  let sbody = "all"; // all | CUC | SGS
  const n0 = new Date();
  let sy = n0.getFullYear(), sm = n0.getMonth();
  let sOutlookMap = {}, sOutlookRK = null;

  const $ = id => document.getElementById(id);
  const MIES_NOM = ["Styczeń","Luty","Marzec","Kwiecień","Maj","Czerwiec","Lipiec","Sierpień","Wrzesień","Październik","Listopad","Grudzień"];
  const DOW = ["Pn","Wt","Śr","Cz","Pt","So","Nd"];
  const pad = n => String(n).padStart(2, "0");
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const sameDay = (a, b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
  const fmtPL = d => d.toLocaleDateString("pl-PL");

  function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return new Date(y,mo-1,da);}
  const _hc = {};
  function holidays(y){ if(_hc[y]) return _hc[y]; const s=new Set(); ["01-01","01-06","05-01","05-03","08-15","11-01","11-11","12-25","12-26"].forEach(md=>s.add(`${y}-${md}`)); const e=easter(y); s.add(keyOf(e)); s.add(keyOf(addDays(e,1))); s.add(keyOf(addDays(e,49))); s.add(keyOf(addDays(e,60))); _hc[y]=s; return s; }
  const bodyOf = a => bodyKey(a);
  const ceilDays = a => Math.max(1, Math.ceil(parseFloat(a.AuditDays) || 1));
  const custodyAt = d => { try { return !!(window.OpiekaModule && OpiekaModule.dayInfo && OpiekaModule.dayInfo(d).father); } catch { return false; } };

  function dayMap(){
    const map = {}; const list = (typeof allAudits!=="undefined" && Array.isArray(allAudits)) ? allAudits : [];
    list.forEach(a => { if (a.AuditorName!==MY_AUDITOR || !a.AuditDateStart || a.AuditStatus==="REJECTED") return;
      const start = new Date(String(a.AuditDateStart).substring(0,10)+"T12:00:00"); const n = ceilDays(a);
      for (let i=0;i<n;i++) (map[keyOf(addDays(start,i))] ||= []).push(a); });
    return map;
  }
  function classify(date, audits){
    const dow = date.getDay(), isWeekend = (dow===0||dow===6);
    const isHol = holidays(date.getFullYear()).has(keyOf(date));
    const custody = custodyAt(date);
    const hasAny = !!(audits && audits.length);
    const extBusy = !!(sOutlookMap[keyOf(date)] && sOutlookMap[keyOf(date)].length);
    const free = !isWeekend && !isHol && !custody && !hasAny && !extBusy;
    return { isWeekend, isHol, custody, hasAny, extBusy, free };
  }

  async function fetchOutlook(startD, endD){
    let token; try { token = await getGraphToken(); } catch { return null; } if (!token) return null;
    const s = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate()).toISOString();
    const e = new Date(endD.getFullYear(), endD.getMonth(), endD.getDate()+1).toISOString();
    let url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${s}&endDateTime=${e}&$select=subject,start,end,isAllDay,showAs&$top=200&$orderby=start/dateTime`;
    const map = {};
    try { let g=0; while (url && g++<8){ const r = await fetch(url,{headers:{Authorization:`Bearer ${token}`,Prefer:'outlook.timezone="Europe/Warsaw"'}}); if(!r.ok) break; const data = await r.json();
      (data.value||[]).forEach(ev=>{ if(ev.showAs==="free") return; if(!ev.start||!ev.end||!ev.start.dateTime||!ev.end.dateTime) return;
        const st=new Date(ev.start.dateTime), en=new Date(ev.end.dateTime); if(isNaN(st)||isNaN(en)) return;
        let d=new Date(st.getFullYear(),st.getMonth(),st.getDate()); const last=new Date(en.getFullYear(),en.getMonth(),en.getDate()); if(ev.isAllDay) last.setDate(last.getDate()-1);
        let gg=0; while(d<=last && gg++<40){ (map[keyOf(d)] ||= []).push(ev); d=addDays(d,1); } });
      url = data["@odata.nextLink"] || null; } } catch { return null; }
    return map;
  }
  function ensureOutlook(){
    const rs = new Date(sy, sm, 1), re = new Date(sy, sm+1, 0);
    const rk = keyOf(rs)+"_"+keyOf(re); if (rk === sOutlookRK) return; sOutlookRK = rk;
    fetchOutlook(rs, re).then(map => { if (map) { sOutlookMap = map; renderGrid(); renderFree(); renderDayDetail();
      if (calDayFilter && typeof renderTable === "function") renderTable(); } }); // odśwież wiersz info w tabeli
  }

  // Pozycje spoza audytów dla danego dnia (opieka + spotkania Outlook) — używane też w tabeli
  function dayExtras(k){
    const d = new Date(k+"T12:00:00");
    let custody = null;
    try { if (window.OpiekaModule && OpiekaModule.dayInfo){ const i = OpiekaModule.dayInfo(d); if (i.father) custody = i.reason; } } catch {}
    const outlook = (sOutlookMap[k] || []).filter(e => e.showAs !== "free").map(e => {
      let t = ""; if (!e.isAllDay && e.start && e.start.dateTime){ const x = new Date(e.start.dateTime); if (!isNaN(x)) t = pad(x.getHours())+":"+pad(x.getMinutes()); }
      return { time: t, subject: e.subject || "(bez tytułu)" };
    });
    return { custody, outlook };
  }

  function selectDay(k){
    calDayFilter = (calDayFilter === k) ? null : k; // toggle
    if (typeof renderTable === "function") renderTable();
    renderGrid(); updateActiveDay(); renderDayDetail();
  }

  function updateActiveDay(){
    const el = $("scal-activeday"); if (!el) return;
    if (calDayFilter){ const d = new Date(calDayFilter+"T12:00:00");
      el.className = "scal-activeday"; el.innerHTML = `Tabela: <strong>${fmtPL(d)}</strong> <button id="scal-clearday" class="scal-clearday" title="Pokaż wszystkie">✕</button>`;
      const b = $("scal-clearday"); if (b) b.onclick = () => selectDay(calDayFilter);
    } else { el.className = "scal-activeday hidden"; el.innerHTML = ""; }
  }

  // Szczegół wybranego dnia: audyty + spotkania Outlook + opieka
  function renderDayDetail(){
    const box = $("scal-daydetail"); if (!box) return;
    if (!calDayFilter){ box.className = "scal-daydetail hidden"; box.innerHTML = ""; return; }
    const k = calDayFilter, d = new Date(k+"T12:00:00"), map = dayMap();
    const audits = map[k] || [];
    const ext = (sOutlookMap[k] || []).filter(e => e.showAs !== "free");
    const rows = [];
    let custody = null;
    try { if (window.OpiekaModule && OpiekaModule.dayInfo){ const i = OpiekaModule.dayInfo(d); if (i.father) custody = i.reason; } } catch {}
    if (custody) rows.push(`<div class="db-row db-custody">👨‍👦 Opieka <span class="db-sub">${escHtml(custody)}</span></div>`);
    audits.forEach(a => { rows.push(`<div class="db-row db-audit ${bodyCls(a)}">📋 ${escHtml(a.Title||"Audyt")} <span class="db-sub">${bodyLabel(a)}</span></div>`); });
    ext.forEach(e => { let t=""; if (!e.isAllDay && e.start && e.start.dateTime){ const x=new Date(e.start.dateTime); if(!isNaN(x)) t=pad(x.getHours())+":"+pad(x.getMinutes())+" "; } rows.push(`<div class="db-row db-ext">📆 ${t}${escHtml(e.subject||"(bez tytułu)")}</div>`); });
    if (!rows.length){ const dow = d.getDay(); rows.push(`<div class="db-row db-free">${(dow===0||dow===6)?"Weekend":"✓ Wolny dzień"}</div>`); }
    box.className = "scal-daydetail"; box.innerHTML = rows.join("");
  }

  function renderGrid(){
    const grid = $("scal-grid"); if (!grid) return;
    grid.innerHTML = ""; const map = dayMap(); const today = new Date();
    DOW.forEach(d => { const h=document.createElement("div"); h.className="scal-dow"; h.textContent=d; grid.appendChild(h); });
    const first = new Date(sy, sm, 1), lead = (first.getDay()+6)%7, dim = new Date(sy, sm+1, 0).getDate();
    for (let i=0;i<lead;i++) grid.appendChild(document.createElement("div"));
    for (let d=1; d<=dim; d++){
      const dd = new Date(sy, sm, d); const k = keyOf(dd);
      const audits = (map[k]||[]).filter(a => sbody==="all" || bodyOf(a)===sbody);
      const cl = classify(dd, map[k]);
      const cell = document.createElement("div"); cell.className = "scal-day";
      if (audits.length){ const kinds=[...new Set(audits.map(bodyOf))];
        cell.classList.add(kinds.length>1?"has-both":"has-"+BODY_INFO[kinds[0]].cls);
        if (cl.custody) cell.classList.add("conflict-edge"); } // audyt w dzień opieki
      else if (cl.extBusy) cell.classList.add("busy-other"); // realnie zajęty (spotkanie/szkolenie Outlook) → czerwony
      else if (cl.free) cell.classList.add("free");
      else if (cl.isWeekend || cl.isHol) cell.classList.add("off");
      if (cl.custody && !audits.length) cell.classList.add("custody"); // opieka = fioletowa krawędź (nie czerwony)
      if (sameDay(dd, today)) cell.classList.add("today");
      if (calDayFilter === k) cell.classList.add("sel");
      cell.textContent = d;
      const parts = (map[k]||[]).map(a => `• ${a.Title||"—"} (${bodyOf(a)})`);
      const ext = (sOutlookMap[k]||[]).map(e => `📆 ${e.subject||"(bez tytułu)"}`);
      cell.title = fmtPL(dd) + (parts.length?`\n`+parts.join("\n"):"") + (ext.length?`\n`+ext.join("\n"):"") + (cl.free&&!parts.length&&!ext.length?`\n✓ wolny`:"") + (cl.custody?`\n👨‍👦 opieka`:"");
      cell.onclick = () => selectDay(k);
      grid.appendChild(cell);
    }
  }

  function renderFree(){
    const ul = $("scal-free-list"); if (!ul) return; ul.innerHTML = "";
    const map = dayMap(); const start = new Date(); start.setHours(0,0,0,0);
    let found = 0;
    for (let i=0; i<70 && found<6; i++){ const dd = addDays(start, i); const cl = classify(dd, map[keyOf(dd)]);
      if (cl.free){ found++; const li=document.createElement("li"); li.className="scal-free-item";
        li.textContent = dd.toLocaleDateString("pl-PL",{weekday:"short",day:"numeric",month:"short"});
        li.title = "Pokaż ten dzień w tabeli"; li.onclick = () => { sy=dd.getFullYear(); sm=dd.getMonth(); updateLabel(); ensureOutlook(); renderGrid(); selectDay(keyOf(dd)); };
        ul.appendChild(li); } }
    if (!found){ const li=document.createElement("li"); li.className="scal-free-empty"; li.textContent="Brak wolnych w najbliższym czasie"; ul.appendChild(li); }
  }

  function updateLabel(){ const l=$("scal-label"); if (l) l.textContent = `${MIES_NOM[sm]} ${sy}`; }
  function step(dir){ sm+=dir; if(sm<0){sm=11;sy--;} else if(sm>11){sm=0;sy++;} updateLabel(); ensureOutlook(); renderGrid(); }
  function setBody(b){ sbody=(b==="all")?"all":b.toUpperCase(); ["all","cuc","sgs","lf"].forEach(x=>{const el=$(`scal-body-${x}`); if(el) el.classList.toggle("active", x===b);}); renderGrid(); }

  function setup(){
    const p=$("scal-prev"), n=$("scal-next"); if(p) p.onclick=()=>step(-1); if(n) n.onclick=()=>step(1);
    ["all","cuc","sgs","lf"].forEach(x=>{ const el=$(`scal-body-${x}`); if(el) el.onclick=()=>setBody(x); });
    // Domyślnie zwinięty na węższych ekranach (≤1600 px), żeby tabela mieściła się bez przewijania; wybór użytkownika zapamiętany
    { let saved=null; try{ saved=localStorage.getItem("scal-collapsed"); }catch{}
      collapsed = saved!=null ? saved==="1" : (window.innerWidth>768 && window.innerWidth<=1600);
      const box=$("myaudits-cal"); if(box) box.classList.toggle("collapsed", collapsed); }
    const t=$("scal-toggle"); if(t) t.onclick=()=>{ collapsed=!collapsed; const box=$("myaudits-cal"); if(box) box.classList.toggle("collapsed", collapsed); try{ localStorage.setItem("scal-collapsed", collapsed?"1":"0"); }catch{} };
  }
  function render(){ if(!inited){ setup(); inited=true; } updateLabel(); ensureOutlook(); renderGrid(); renderFree(); updateActiveDay(); renderDayDetail(); }
  function refresh(){ if(!inited) return; renderGrid(); renderFree(); updateActiveDay(); renderDayDetail(); }

  return { render, refresh, dayExtras };
})();
window.SideCalModule = SideCalModule;

// ============================================================
// ZGŁOSZENIA ROZWOJU — panel "do dewelopera" (lista DevRequests)
// ============================================================
const DevModule = (function () {
  const $ = id => document.getElementById(id);
  const STAT = ["Nowe", "W realizacji", "Zrobione"];

  function open() { show("dev-overlay"); renderList(); }
  function close() { hide("dev-overlay"); }

  async function submit() {
    const title = ($("dev-title").value || "").trim();
    const desc  = ($("dev-desc").value || "").trim();
    if (!title) { showToast("Podaj tytuł zgłoszenia", "warn"); $("dev-title").focus(); return; }
    const btn = $("dev-submit"); btn.disabled = true; btn.textContent = "Wysyłanie…";
    try {
      await addDevRequest({ Title: title, Description: desc || null, ReqStatus: "Nowe" });
      $("dev-title").value = ""; $("dev-desc").value = "";
      showToast("💡 Zgłoszenie wysłane — dzięki!", "success");
      renderList();
    } catch (e) {
      showToast("Błąd wysyłania: " + (e.message || "").substring(0, 80), "error");
    } finally { btn.disabled = false; btn.textContent = "📨 Wyślij zgłoszenie"; }
  }

  function badgeClass(s) {
    return s === "Zrobione" ? "done" : s === "W realizacji" ? "prog" : "new";
  }

  async function renderList() {
    const ul = $("dev-list");
    ul.innerHTML = '<li class="dev-empty">Ładowanie…</li>';
    let items = [];
    try { items = await fetchDevRequests(); }
    catch (e) {
      const msg = /404/.test(e.message || "")
        ? 'Lista „DevRequests" jeszcze nie istnieje w SharePoint — utwórz ją, aby zgłoszenia się zapisywały.'
        : 'Nie udało się wczytać zgłoszeń (' + escHtml((e.message || "").substring(0, 80)) + ').';
      ul.innerHTML = '<li class="dev-empty">' + msg + '</li>';
      return;
    }
    if (!items.length) { ul.innerHTML = '<li class="dev-empty">Brak zgłoszeń — dodaj pierwsze powyżej.</li>'; return; }
    ul.innerHTML = items.map(it => {
      const st = it.ReqStatus || "Nowe";
      const date = it.Created ? new Date(it.Created).toLocaleDateString("pl-PL") : "";
      const opts = STAT.map(s => '<option value="' + s + '"' + (s === st ? " selected" : "") + '>' + s + '</option>').join("");
      return '<li class="dev-item">' +
        '<div class="dev-item-head">' +
          '<span class="dev-status ' + badgeClass(st) + '">' + escHtml(st) + '</span>' +
          '<span class="dev-item-title">' + escHtml(it.Title || "—") + '</span>' +
          '<span class="dev-item-date">' + escHtml(date) + '</span>' +
        '</div>' +
        (it.Description ? '<p class="dev-item-desc">' + escHtml(it.Description).replace(/\n/g, "<br>") + '</p>' : '') +
        '<div class="dev-item-actions"><label>Status:</label>' +
          '<select class="dev-status-sel" data-id="' + it.Id + '">' + opts + '</select></div>' +
      '</li>';
    }).join("");
    ul.querySelectorAll(".dev-status-sel").forEach(sel => {
      sel.onchange = async () => {
        const id = parseInt(sel.dataset.id);
        try { await updateDevRequest(id, { ReqStatus: sel.value }); showToast("Zaktualizowano status", "success"); renderList(); }
        catch (e) { showToast("Błąd zmiany statusu", "error"); }
      };
    });
  }

  function setup() {
    const fab = $("btn-dev-request"); if (fab) fab.onclick = open;
    const c = $("dev-close"); if (c) c.onclick = close;
    const ov = $("dev-overlay"); if (ov) ov.onclick = e => { if (e.target === ov) close(); };
    const s = $("dev-submit"); if (s) s.onclick = submit;
  }

  return { setup, open };
})();
window.DevModule = DevModule;

// ============================================================
// ROZLICZENIE CU — eksport miesięczny .xlsx (układ 1:1 z pliku) + raporty
// ============================================================
const SettleModule = (function () {
  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, "0");
  const r2 = x => Math.round((x || 0) * 100) / 100;

  function myRows() {
    return (Array.isArray(allAudits) ? allAudits : []).filter(a => a.AuditorName === MY_AUDITOR);
  }
  function bodyFilter() { const el = $("settle-body-select"); return el ? el.value : "all"; }   // UWAGA: #settle-body to sekcja w oknie audytu
  function rowsByBody() {
    const b = bodyFilter(), inc = $("settle-incl-rejected"), withRej = !!(inc && inc.checked);
    // Rozliczenie ujmuje audyty zaplanowane (PLANNED/SCHEDULED) i wykonane, ale NIE odwołane (REJECTED) — chyba że zaznaczono „uwzględnij odwołane”
    return myRows().filter(a => (b === "all" || certBodyOf(a) === b) && (withRej || a.AuditStatus !== "REJECTED"));
  }
  function rejectedInMonth() {
    const m = $("settle-month") ? $("settle-month").value : "", b = bodyFilter(), inc = $("settle-incl-rejected");
    if (!m || (inc && inc.checked)) return [];
    return myRows().filter(a => a.AuditStatus === "REJECTED" && monthKeyOf(a) === m && (b === "all" || certBodyOf(a) === b));
  }
  function monthKeyOf(a) { return settleMonthOf(a); }
  // Wykonane w tym miesiącu, ale przeniesione do rozliczenia w innym (SettleMonth)
  function movedOutOfMonth() {
    const m = $("settle-month") ? $("settle-month").value : "";
    if (!m) return [];
    return rowsByBody().filter(a => settleMonthMoved(a) && String(a.AuditDateStart).substring(0, 7) === m);
  }
  // ── Okres zestawienia (Michał 2026-11-16): cały miesiąc albo półmiesięcznie (CU fakturuje klientów co pół miesiąca, wg umowy) ──
  function periodKey() { const el = $("settle-period"); return el ? el.value : "all"; }
  function doneOnly() { const el = $("settle-done-only"); return !!(el && el.checked); }
  // Zakres dni wybranego okresu i opis do nazw plików / PDF
  function periodInfo(m) {
    const p = periodKey(), [yy, mm] = String(m || "").split("-").map(Number), last = new Date(yy, mm, 0).getDate();
    const from = p === "h2" ? 16 : 1, to = p === "h1" ? 15 : last;
    return { p, from, to, suffix: p === "all" ? "" : (p === "h1" ? "_01-15" : "_16-" + last),
      label: p === "all" ? "" : `${pad(from)}–${pad(to)}.${pad(mm)}.${yy}`, range: `${pad(from)}.${pad(mm)} – ${pad(to)}.${pad(mm)}.${yy}` };
  }
  // Dzień audytu w okresie; audyt przeniesiony z innego miesiąca (SettleMonth) liczy się w pierwszej połowie
  function inPeriod(a, m) {
    const pi = periodInfo(m); if (pi.p === "all") return true;
    if (settleMonthMoved(a)) return pi.p === "h1";
    const d = parseInt(String(a.AuditDateStart || "").substring(8, 10), 10); return d >= pi.from && d <= pi.to;
  }
  // Wszystkie pozycje okresu (bez filtra wykonania) — do informacji o pominiętych niewykonanych
  function periodRowsAll() {
    const m = $("settle-month").value; if (!m) return [];
    return rowsByBody().filter(a => monthKeyOf(a) === m && inPeriod(a, m));
  }
  function monthRows() {
    const m = $("settle-month").value; if (!m) return [];
    return periodRowsAll().filter(a => !doneOnly() || a.AuditStatus === "DONE")
      .sort((x, y) => String(x.AuditDateStart).localeCompare(String(y.AuditDateStart)));
  }
  function notDoneInPeriod() { return doneOnly() ? periodRowsAll().filter(a => a.AuditStatus !== "DONE") : []; }
  function openRows() {
    return rowsByBody().filter(a => a.AuditDateStart && settleStatusOf(a) !== "Rozliczony")
      .sort((x, y) => String(x.AuditDateStart).localeCompare(String(y.AuditDateStart)));
  }

  // ── Arkusz w układzie pliku "Rozliczenie audytów" (kolumny A–O jak w oryginale + P: status rozliczenia) ──
  // Bez wynagrodzenia i „Razem”: Excel idzie do księgowości CU do fakturowania klientów; moje kwoty są tylko w raporcie PDF (Michał 2026-11-17)
  function buildWorkbook(rows, sheetName) {
    const hdr1 = ["DATA AUDYTU", "Klient", "PRJ", "SYSTEM", "liczba dni audytowych", "Obrót AAF / inny rodzaj opłat",
      "Typ audytu / uwagi", "KOSZTY AUDYTU", "", "", "", "", "", "", "", "Status rozliczenia"];
    const hdr2 = ["", "", "", "", "", "", "", "Trasa", "Km", "KM calc (km*stawka)", "KM calc office", "Hotel", "Highway", "other costs", "Bilety PKP, LOT", ""];
    const aoa = [hdr1, hdr2];
    const sums = { I: 0, J: 0, L: 0, M: 0, N: 0, O: 0 };
    rows.forEach(a => {
      const c = settleCalc(a);
      const d = a.AuditDateStart ? new Date(String(a.AuditDateStart).substring(0, 10) + "T12:00:00") : null;
      const typ = [a.AuditType || "", a.SettleNote || ""].filter(Boolean).join(" — ");
      const km = a.SettleKm != null && a.SettleKm !== "" ? settleNum(a.SettleKm) : null;
      const n = v => (v != null && v !== "") ? settleNum(v) : null;
      aoa.push([d, a.Title || "", a.ProjectID || "", a.Program || "", a.AuditDays != null ? a.AuditDays : "",
        a.SettleFeeBasis || "", typ, a.SettleRoute || "", km, km != null ? c.kmCost : null, "",
        n(a.SettleHotel), n(a.SettleHighway), n(a.SettleOther), n(a.SettleTickets),
        settleStatusLabel(a)]);
      sums.I += km || 0; sums.J += km != null ? c.kmCost : 0; sums.L += settleNum(a.SettleHotel); sums.M += settleNum(a.SettleHighway);
      sums.N += settleNum(a.SettleOther); sums.O += settleNum(a.SettleTickets);
    });
    aoa.push(["SUMA", "", "", "", "", "", "", "", r2(sums.I), r2(sums.J), "", r2(sums.L), r2(sums.M), r2(sums.N), r2(sums.O), ""]);

    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    ws["!merges"] = [
      { s: { r: 0, c: 7 }, e: { r: 0, c: 14 } }, // KOSZTY AUDYTU H1:O1
      ...[0, 1, 2, 3, 4, 5, 6, 15].map(c => ({ s: { r: 0, c }, e: { r: 1, c } })),
    ];
    ws["!cols"] = [12, 34, 10, 10, 8, 16, 34, 34, 7, 12, 10, 9, 9, 10, 12, 16].map(w => ({ wch: w }));
    // Formaty: daty i kwoty
    const range = XLSX.utils.decode_range(ws["!ref"]);
    for (let R = 2; R <= range.e.r; R++) {
      const dc = ws[XLSX.utils.encode_cell({ r: R, c: 0 })]; if (dc && dc.v instanceof Date) dc.z = "dd.mm.yyyy";
      [9, 11, 12, 13, 14].forEach(C => { const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]; if (cell && typeof cell.v === "number") cell.z = "#,##0.00"; });
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName.substring(0, 31));
    return wb;
  }

  function exportMonth() {
    const m = $("settle-month").value;
    if (!m) { showToast("Wybierz miesiąc", "warn"); return; }
    const rows = monthRows(), pi = periodInfo(m);
    if (!rows.length) { showToast("Brak " + (doneOnly() ? "wykonanych " : "") + "audytów w wybranym okresie dla wybranej jednostki", "warn"); return; }
    const wb = buildWorkbook(rows, "Audyty " + m + pi.suffix);
    saveWorkbook(wb, `Rozliczenie_${bodyFilter()}_${m}${pi.suffix}${doneOnly() ? "_wykonane" : ""}.xlsx`);
    showToast(`⬇ Wyeksportowano ${rows.length} audytów (${pi.label || m})`, "success");
  }
  function exportOpen() {
    const rows = openRows();
    if (!rows.length) { showToast("Brak nierozliczonych audytów", "warn"); return; }
    const today = new Date().toISOString().substring(0, 10);
    const wb = buildWorkbook(rows, "Nierozliczone");
    saveWorkbook(wb, `Rozliczenie_${bodyFilter()}_nierozliczone_${today}.xlsx`);
    showToast(`⬇ Wyeksportowano ${rows.length} nierozliczonych`, "success");
  }

  // ── Raport PDF do faktury (jedna jednostka, jeden miesiąc) ──
  // Zasady (Michał 2026-09-21): bez stawki dziennej przy audytach; wynagrodzenie jedną kwotą w podsumowaniu; koszty w pełnym rozbiciu.
  const PDF_BODIES = { CUC: { short: "CU", full: "Control Union" }, SGS: { short: "SGS", full: "SGS" }, LF: { short: "LF", full: "LogisticFit Sp. z o.o." }, all: { short: "WSZYSCY", full: "wszyscy zleceniodawcy" } };
  const MIES_FULL = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
  const LF_COMPANY = "LF Assurance · Gocławska 9B/7, 03-810 Warszawa · NIP 9182077986 · REGON 527791960";
  const num2 = n => { const [i, d] = (Math.round((n || 0) * 100) / 100).toFixed(2).split("."); return i.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "," + d; };   // 6 000,00 (zwykła spacja — font PDF)
  const numOrDash = n => n ? num2(n) : "—";

  async function buildPdf(rows, layout, month, body) {
    await loadPdfFonts();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: layout === "A" ? "landscape" : "portrait", unit: "mm", format: "a4" });
    registerPdfFonts(doc);
    const F = pdfFontRegular ? "Archivo" : "helvetica";
    const T = t => LfaTheme.triplet(t, "light");
    const GRANAT = T("--lfa-granat"), BORDO = T("--lfa-bordo"), MOS = T("--lfa-mosiadz-text"), INK = T("--lfa-atrament"), MUTED = T("--lfa-szary"),
      PAPIER = T("--lfa-papier"), LINE = T("--lfa-border"), TINT = T("--lfa-info-bg"), DISK = T("--lfa-surface-2"), WHITE = T("--lfa-surface");
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), MX = 14;
    const [yy, mm] = month.split("-"); const bd = Object.assign({}, PDF_BODIES[body] || { short: body, full: body });
    const multi = body === "all";                                     // raport wspólny: kolumna Jednostka + podsumowanie per jednostka
    const bodyShort = a => PDF_BODIES[bodyKey(a)].short;
    if (multi) { const present = BODY_KEYS.filter(k => rows.some(a => bodyKey(a) === k)); bd.short = present.map(k => PDF_BODIES[k].short).join("-"); bd.full = present.map(k => PDF_BODIES[k].full).join(" + "); }
    if (multi) rows = rows.slice().sort((x, y) => (BODY_KEYS.indexOf(bodyKey(x)) - BODY_KEYS.indexOf(bodyKey(y))) || String(x.AuditDateStart).localeCompare(String(y.AuditDateStart)));
    const now = new Date(); const issued = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear();
    const pi = periodInfo(month);   // okres: cały miesiąc albo połowa (1–15 / 16–koniec)
    const nr = "R/" + yy + "/" + mm + "/" + bd.short + (pi.p === "h1" ? "-H1" : pi.p === "h2" ? "-H2" : "-001");
    const periodTitle = MIES_FULL[parseInt(mm) - 1] + " " + yy + (pi.p === "all" ? "" : " (" + pi.label + ")");
    const auditor = String(MY_AUDITOR || "").split(" ").reverse().join(" ");
    const has = v => v != null && v !== "";

    const items = rows.map(a => { const c = settleCalc(a); return { a, c,
      date: a.AuditDateStart ? formatDate(a.AuditDateStart) : "—", days: settleNum(a.AuditDays),
      km: has(a.SettleKm) ? settleNum(a.SettleKm) : null, kmCost: has(a.SettleKm) ? c.kmCost : 0,
      hotel: settleNum(a.SettleHotel), highway: settleNum(a.SettleHighway), other: settleNum(a.SettleOther), tickets: settleNum(a.SettleTickets) }; });
    const sum = k => r2(items.reduce((s, i) => s + (i[k] || 0), 0));
    const audits = items.filter(i => feeEligible(i.a)), meetings = items.filter(i => !feeEligible(i.a));
    const costs = r2(items.reduce((s, i) => s + i.c.costs, 0)), fee = r2(audits.reduce((s, i) => s + i.c.fee, 0));
    const days = r2(audits.reduce((s, i) => s + (i.days || 0), 0));
    const rates = [...new Set(items.filter(i => i.km != null).map(i => i.c.rate))];
    const rateTxt = rates.length === 1 ? num2(rates[0]) + " zł / km" : rates.length ? "wg audytu" : "—";
    const daysTxt = (Number.isInteger(days) ? String(days) : num2(days)) + (days === 1 ? " dzień audytowy" : " dni audytowych");
    const kindTag = i => isMeeting(i.a) ? " (" + i.a.AuditType.toLowerCase() + ")" : "";

    // Znak LF Assurance (wektor z 01_znak.svg), s = wysokość w mm
    function drawMark(x, y, sz) {
      const k = sz / 535.69, px = v => x + v * k, py = v => y + v * k;
      doc.setLineCap("round");
      doc.setDrawColor(...BORDO); doc.setLineWidth(54 * k); doc.line(px(320), py(332.6), px(449.3), py(476.2));
      doc.setFillColor(...BORDO); doc.circle(px(449.3), py(476.2), 33.5 * k, "F");
      doc.setFillColor(...DISK); doc.circle(px(206), py(206), 156 * k, "F");
      doc.setDrawColor(...GRANAT); doc.setLineWidth(10 * k);
      doc.circle(px(206), py(206), 130 * k, "S");
      doc.line(px(76), py(206), px(336), py(206)); doc.line(px(91.7), py(144), px(320.3), py(144));
      doc.line(px(91.7), py(268), px(320.3), py(268)); doc.line(px(206), py(76), px(206), py(336));
      doc.ellipse(px(206), py(206), 45 * k, 130 * k, "S"); doc.ellipse(px(206), py(206), 88 * k, 130 * k, "S");
      doc.setDrawColor(...BORDO); doc.setLineWidth(24 * k); doc.circle(px(206), py(206), 168 * k, "S");
      doc.setLineCap("butt");
    }
    function header(docTitle) {
      drawMark(MX, 11, 14);
      doc.setFont(F, "bold"); doc.setFontSize(11.5);
      doc.setTextColor(...BORDO); doc.text("LF", MX + 16, 18.5);
      doc.setTextColor(...GRANAT); doc.text("ASSURANCE", MX + 16 + doc.getTextWidth("LF "), 18.5);
      doc.setFont(F, "normal"); doc.setFontSize(6.5); doc.setTextColor(...MOS); doc.text("AUDIT SYSTEM", MX + 16, 22.6, { charSpace: 0.5 });
      doc.setFont(F, "bold"); doc.setFontSize(9); doc.setTextColor(...GRANAT); doc.text(docTitle, W - MX, 15, { align: "right" });
      doc.setFont(F, "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
      doc.text("Nr " + nr, W - MX, 19.5, { align: "right" }); doc.text("Wystawiono " + issued, W - MX, 23.5, { align: "right" });
      doc.setDrawColor(...MOS); doc.setLineWidth(0.3); doc.line(MX, 28.5, W - MX, 28.5);
    }
    function title(h, sub) {
      doc.setFont(F, "bold"); doc.setFontSize(15); doc.setTextColor(...GRANAT); doc.text(h, MX, 38.5);
      doc.setFont(F, "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(sub, MX, 44);
    }
    const bordoUnderHead = d => { if (d.section === "head") { doc.setDrawColor(...BORDO); doc.setLineWidth(0.5); doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height); } };
    const tStyles = { font: F, fontSize: 7.6, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.15 }, cellPadding: { top: 2.2, right: 2.4, bottom: 2.2, left: 2.4 }, overflow: "linebreak", valign: "top" };
    const tHead = { font: F, fontStyle: "bold", fontSize: 6.6, fillColor: WHITE, textColor: GRANAT, lineWidth: 0 };
    const tFoot = { font: F, fontStyle: "bold", fontSize: 7.6, fillColor: TINT, textColor: GRANAT, lineWidth: 0 };
    const R = { halign: "right" };
    const room = (y, need) => { if (y + need > H - 18) { doc.addPage(); return 20; } return y; };

    const costHead = ["Data", "Klient", "Trasa", "Km", "Km zł", "Hotel", "Autostr.", "Inne", "Bilety", "Koszty"];
    const costRow = i => [i.date, (i.a.Title || "—") + kindTag(i), i.a.SettleRoute || "—", i.km != null ? String(i.km) : "—", i.km != null ? num2(i.kmCost) : "—",
      numOrDash(i.hotel), numOrDash(i.highway), numOrDash(i.other), numOrDash(i.tickets), num2(i.c.costs)];
    const costFoot = ["Razem koszty", "", "", String(Math.round(sum("km"))), num2(sum("kmCost")), num2(sum("hotel")), num2(sum("highway")), num2(sum("other")), num2(sum("tickets")), num2(costs)];
    const notes = items.filter(i => i.a.SettleNote).map(i => (i.a.Title || "") + ": " + i.a.SettleNote);

    let y;
    if (layout === "A") {
      // ── A · Zestawienie tabelaryczne (układ jak Excel) ──
      header("RAPORT ROZLICZENIA");
      title("Rozliczenie audytów — " + periodTitle, bd.full + " · audytor: " + auditor);
      const meta = [["Jednostka", bd.full + " (" + bd.short + ")"], ["Okres", pi.range], ["Audyty", audits.length + " · " + daysTxt + (meetings.length ? " · spotkania: " + meetings.length : "")], ["Stawka km", rateTxt]];
      doc.setFillColor(...PAPIER); doc.roundedRect(MX, 48, W - 2 * MX, 12, 1.5, 1.5, "F");
      const cw = (W - 2 * MX) / meta.length;
      meta.forEach((mt, i) => { const x = MX + 4 + i * cw;
        doc.setFont(F, "normal"); doc.setFontSize(6); doc.setTextColor(...MOS); doc.text(mt[0].toUpperCase(), x, 52.6, { charSpace: 0.4 });
        doc.setFont(F, "bold"); doc.setFontSize(8.5); doc.setTextColor(...INK); doc.text(mt[1], x, 57.2); });
      doc.autoTable({
        startY: 64, margin: { left: MX, right: MX, bottom: 20 }, theme: "plain", styles: tStyles, headStyles: tHead, footStyles: tFoot, showFoot: "lastPage", didDrawCell: bordoUnderHead,
        head: [["Data", "Klient", "PRJ", "Program", "Dni", "Trasa", "Km", "Km zł", "Hotel", "Autostr.", "Inne", "Bilety", "Koszty"].concat(multi ? ["Jedn."] : [])],
        body: items.map(i => { const r = costRow(i); return [r[0], i.a.Title || "—", i.a.ProjectID || "—", isMeeting(i.a) ? i.a.AuditType + (isPaidTraining(i.a) ? " · " + (i.a.Program || "") : "") : (i.a.Program || "—"), (feeEligible(i.a) && i.days) ? String(i.days) : "—", r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9]].concat(multi ? [bodyShort(i.a)] : []); }),
        foot: [[{ content: "Razem koszty", colSpan: 4 }, String(days), "", costFoot[3], costFoot[4], costFoot[5], costFoot[6], costFoot[7], costFoot[8], costFoot[9]].concat(multi ? [""] : [])],
        columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: multi ? 44 : 52, fontStyle: "bold", textColor: GRANAT }, 2: { cellWidth: 17 }, 3: { cellWidth: 22 }, 4: { cellWidth: 11, ...R }, 5: { cellWidth: "auto", textColor: MUTED },
          6: { cellWidth: 13, ...R }, 7: { cellWidth: 18, ...R }, 8: { cellWidth: 17, ...R }, 9: { cellWidth: 17, ...R }, 10: { cellWidth: 15, ...R }, 11: { cellWidth: 15, ...R }, 12: { cellWidth: 20, ...R, fontStyle: "bold" }, 13: { cellWidth: 12, fontStyle: "bold", textColor: MOS } },
        didParseCell: d => { if (d.section !== "body" && [4, 6, 7, 8, 9, 10, 11, 12].includes(d.column.index) && !(d.cell.colSpan > 1)) d.cell.styles.halign = "right"; },
      });
      y = room(doc.lastAutoTable.finalY + 8, 30);
    } else {
      // ── C · Załącznik do faktury (pozycja 1: wynagrodzenie, pozycja 2: koszty) ──
      header(multi ? "RAPORT ROZLICZENIA — WSZYSCY ZLECENIODAWCY" : "SPECYFIKACJA DO FAKTURY");
      title("Rozliczenie usług audytowych — " + periodTitle, (multi ? "Jednostki: " : "Zleceniodawca: ") + bd.full + " · Wykonawca: LF Assurance, " + auditor);
      const secTitle = (n, t, yy2) => { doc.setFont(F, "bold"); doc.setFontSize(8); doc.setTextColor(...GRANAT); doc.text(n + "   " + t.toUpperCase(), MX, yy2, { charSpace: 0.35 });
        doc.setDrawColor(...MOS); doc.setLineWidth(0.25); doc.line(MX + doc.getTextWidth(n + "   " + t.toUpperCase()) + t.length * 0.35 + 6, yy2 - 1, W - MX, yy2 - 1); };
      secTitle("1", "Wynagrodzenie za dni audytowe", 52);
      doc.autoTable({
        startY: 55, margin: { left: MX, right: MX, bottom: 20 }, theme: "plain", styles: tStyles, headStyles: tHead, footStyles: tFoot, showFoot: "lastPage", didDrawCell: bordoUnderHead,
        head: [["Data", "Klient"].concat(multi ? ["Jedn."] : []).concat(["PRJ", "Program", "Rodzaj", "Dni"])],
        body: audits.map(i => [i.date, i.a.Title || "—"].concat(multi ? [bodyShort(i.a)] : []).concat([i.a.ProjectID || "—", i.a.Program || "—", i.a.AuditType ? shortType(i.a.AuditType) : "—", i.days ? String(i.days) : "—"])),
        foot: [[{ content: "Wynagrodzenie wg umowy · " + daysTxt, colSpan: multi ? 6 : 5 }, { content: num2(fee) + " zł", styles: { halign: "right" } }]],
        columnStyles: multi
          ? { 0: { cellWidth: 20 }, 1: { cellWidth: "auto", fontStyle: "bold", textColor: GRANAT }, 2: { cellWidth: 14, fontStyle: "bold", textColor: MOS }, 3: { cellWidth: 18 }, 4: { cellWidth: 24 }, 5: { cellWidth: 30 }, 6: { cellWidth: 24, ...R } }
          : { 0: { cellWidth: 22 }, 1: { cellWidth: "auto", fontStyle: "bold", textColor: GRANAT }, 2: { cellWidth: 20 }, 3: { cellWidth: 26 }, 4: { cellWidth: 34 }, 5: { cellWidth: 26, ...R } },
        didParseCell: d => { if (d.section === "head" && d.column.index === (multi ? 6 : 5)) d.cell.styles.halign = "right"; },
      });
      y = room(doc.lastAutoTable.finalY + 10, 30);
      secTitle("2", "Koszty audytów", y);
      doc.autoTable({
        startY: y + 3, margin: { left: MX, right: MX, bottom: 20 }, theme: "plain", styles: { ...tStyles, fontSize: 7.2 }, headStyles: tHead, footStyles: tFoot, showFoot: "lastPage", didDrawCell: bordoUnderHead,
        head: [costHead.concat(multi ? ["Jedn."] : [])], body: items.map(i => costRow(i).concat(multi ? [bodyShort(i.a)] : [])), foot: [[{ content: "Razem koszty", colSpan: 3 }, costFoot[3], costFoot[4], costFoot[5], costFoot[6], costFoot[7], costFoot[8], costFoot[9]].concat(multi ? [""] : [])],
        columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: multi ? 30 : 34, fontStyle: "bold", textColor: GRANAT }, 2: { cellWidth: "auto", textColor: MUTED }, 3: { cellWidth: 11, ...R }, 4: { cellWidth: 16, ...R }, 5: { cellWidth: 15, ...R },
          6: { cellWidth: 15, ...R }, 7: { cellWidth: 13, ...R }, 8: { cellWidth: 14, ...R }, 9: { cellWidth: multi ? 19 : 22, ...R, fontStyle: "bold" }, 10: { cellWidth: 11, fontStyle: "bold", textColor: MOS } },
        didParseCell: d => { if (d.section !== "body" && d.column.index >= 3 && !(d.cell.colSpan > 1)) d.cell.styles.halign = "right"; },
      });
      y = room(doc.lastAutoTable.finalY + 8, multi ? 60 : 46);
    }

    // Podsumowanie: koszty + wynagrodzenie (jedna kwota) = razem do faktury
    const bw = 92, bx = W - MX - bw, rh = 7;
    const line = (label, val, yy3, strong) => {
      if (strong) { doc.setFillColor(...GRANAT); doc.rect(bx, yy3, bw, rh + 2, "F"); doc.setTextColor(...PAPIER); doc.setFont(F, "bold"); doc.setFontSize(9.5); doc.text(label, bx + 4, yy3 + 5.9); doc.text(val, bx + bw - 4, yy3 + 5.9, { align: "right" }); }
      else { doc.setTextColor(...INK); doc.setFont(F, "normal"); doc.setFontSize(8.2); doc.text(label, bx + 4, yy3 + 4.8); doc.text(val, bx + bw - 4, yy3 + 4.8, { align: "right" }); doc.setDrawColor(...LINE); doc.setLineWidth(0.15); doc.line(bx, yy3 + rh, bx + bw, yy3 + rh); }
    };
    let yl = y;
    if (multi) {
      BODY_KEYS.forEach(bk => { const its = items.filter(i => bodyKey(i.a) === bk); if (!its.length) return;
        const bc = r2(its.reduce((s2, i) => s2 + i.c.costs, 0)), bf = r2(its.filter(i => feeEligible(i.a)).reduce((s2, i) => s2 + i.c.fee, 0));
        line(PDF_BODIES[bk].short + " · koszty", num2(bc) + " zł", yl, false); yl += rh;
        line(PDF_BODIES[bk].short + " · wynagrodzenie wg umowy", num2(bf) + " zł", yl, false); yl += rh; });
    } else {
      line("Koszty audytów", num2(costs) + " zł", yl, false); yl += rh;
      line("Wynagrodzenie wg umowy (" + daysTxt + ")", num2(fee) + " zł", yl, false); yl += rh;
    }
    line(multi ? "Razem (netto)" : "Razem do faktury (netto)", num2(r2(costs + fee)) + " zł", yl, true);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.rect(bx, y, bw, (yl - y) + rh + 2, "S");
    // Uwagi po lewej
    doc.setFont(F, "normal"); doc.setFontSize(7.2); doc.setTextColor(...MUTED);
    const noteTxt = ["Wynagrodzenie za dni audytowe zgodnie z umową o współpracy. Stawka dzienna nie jest wykazywana w raporcie."]
      .concat(meetings.length ? ["Spotkania i szkolenia (" + meetings.map(i => i.a.Title).join(", ") + ") rozliczane wyłącznie z kosztów, bez dnia audytowego."] : [])
      .concat(audits.some(i => isPaidTraining(i.a)) ? ["Szkolenia EUDR prowadzone dla Control Union rozliczane jak dni audytowe, wg stawki umownej."] : [])
      .concat(notes.length ? ["Uwagi: " + notes.join("; ")] : []);
    let ny = y + 4; noteTxt.forEach(t => { const ls = doc.splitTextToSize(t, bx - MX - 10); doc.text(ls, MX, ny); ny += ls.length * 3.4 + 1.5; });
    if (layout !== "A") {
      const sy = room(Math.max(yl + rh + 2, ny) + 22, 12);
      doc.setDrawColor(...INK); doc.setLineWidth(0.2); doc.line(MX, sy, MX + 78, sy);
      doc.setFontSize(6.5); doc.setTextColor(...MUTED); doc.text("SPORZĄDZIŁ · " + auditor.toUpperCase() + ", LF ASSURANCE", MX, sy + 3.6);
    }
    // Stopka na każdej stronie
    const pages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) { doc.setPage(p);
      doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(MX, H - 13, W - MX, H - 13);
      doc.setFont(F, "normal"); doc.setFontSize(6.3); doc.setTextColor(...MUTED);
      doc.text(LF_COMPANY, MX, H - 9);
      doc.text("Wygenerowano z LFA CRM System · " + issued + " · strona " + p + " / " + pages, W - MX, H - 9, { align: "right" }); }
    return { doc, fee, costs, filename: "Raport_rozliczenia_" + bd.short + "_" + month + pi.suffix + (layout === "A" ? "_zestawienie" : "_do_faktury") + ".pdf" };
  }

  async function exportPdf() {
    const m = $("settle-month").value, b = bodyFilter();
    if (!m) { showToast("Wybierz miesiąc", "warn"); return; }
    const rows = monthRows();
    if (!rows.length) { showToast("Brak " + (doneOnly() ? "wykonanych " : "") + "audytów w wybranym okresie dla wybranej jednostki", "warn"); return; }
    const btn = $("settle-pdf-btn"); btn.disabled = true; const old = btn.textContent; btn.textContent = "Generuję PDF…";
    try {
      const out = await buildPdf(rows, $("settle-pdf-layout").value, m, b);
      await saveBlobFile(out.doc.output("blob"), out.filename);
      showToast(out.fee ? "⬇ Raport PDF gotowy (" + rows.length + " pozycji)" : "⬇ Raport gotowy — uwaga: wynagrodzenie 0,00 (brak stawki dziennej dla " + b + " lub brak dni audytowych)", out.fee ? "success" : "warn");
    } catch (e) { console.error(e); showToast("Nie udało się wygenerować PDF: " + String(e.message || e).substring(0, 90), "error"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  // ── Podsumowanie wybranego miesiąca ──
  function renderMonthSummary() {
    const box = $("settle-month-summary"); if (!box) return;
    const rows = monthRows(), nd = notDoneInPeriod(), pi = periodInfo($("settle-month").value);
    // Pominięte niewykonane (zaplanowane w tym okresie) — żeby było widać, czego NIE ma w zestawieniu
    const ndHint = nd.length ? '<div class="settle-import-hint">Pominięto niewykonane (bez statusu DONE): <b>' + nd.length + '</b> — ' + nd.map(a => escHtml(a.Title || "—") + " (" + (formatDate(a.AuditDateStart) || "bez daty") + ", " + escHtml(a.AuditStatus || "") + ")").join("; ") + '. Odznacz „tylko wykonane”, jeśli mają być w zestawieniu.</div>' : '';
    const periodHint = pi.p !== "all" ? '<div class="settle-import-hint">Okres: <b>' + pi.range + '</b>' + (doneOnly() ? ', tylko audyty wykonane (DONE)' : '') + '.</div>' : '';
    if (!rows.length) { box.innerHTML = periodHint + ndHint + '<div class="settle-empty">Brak ' + (doneOnly() ? 'wykonanych ' : '') + 'audytów w wybranym okresie.</div>'; return; }
    let costs = 0, fee = 0, total = 0; const byStatus = {};
    rows.forEach(a => { const c = settleCalc(a); costs += c.costs; fee += c.fee; total += c.total; const s = settleStatusOf(a); byStatus[s] = (byStatus[s] || 0) + 1; });
    const rej = rejectedInMonth(), moved = movedOutOfMonth();
    box.innerHTML = periodHint + ndHint +
      (moved.length ? '<div class="settle-import-hint">Przeniesione do rozliczenia w innym miesiącu: <b>' + moved.length + '</b> — ' + moved.map(a => escHtml(a.Title || "—") + " (" + formatDate(a.AuditDateStart) + " → " + escHtml(monthLabel(a.SettleMonth)) + ")").join("; ") + '.</div>' : '') +
      (rej.length ? '<div class="settle-import-hint">Pominięto odwołane (REJECTED): <b>' + rej.length + '</b> — ' + rej.map(a => escHtml(a.Title || "—") + " (" + formatDate(a.AuditDateStart) + ")").join("; ") + '. Zaznacz „uwzględnij odwołane”, jeśli mają być w rozliczeniu.</div>' : '') +
      '<div class="settle-kpis">' +
        kpi("Audyty", rows.length) + kpi("Koszty", fmtPLN(costs)) + kpi("Wynagrodzenie", fmtPLN(fee)) + kpi("Razem", fmtPLN(total)) +
      '</div>' +
      '<div class="settle-statusline">' + ["Nierozliczony", "Wysłany do CU", "Rozliczony"].map(s => {
        const b = bodyFilter();
        const lbl = s === "Wysłany do CU" ? ("Wysłany do " + (b === "SGS" ? "SGS" : b === "CUC" ? "CU" : b === "LF" ? "LogisticFit" : "zleceniodawcy")) : s;
        return '<span class="settle-badge ' + (s === "Rozliczony" ? "done" : s === "Wysłany do CU" ? "sent" : "open") + '">' + lbl + ': ' + (byStatus[s] || 0) + '</span>';
      }).join(" ") + '</div>';
  }
  function kpi(label, val) { return '<div class="settle-kpi"><span class="settle-kpi-val">' + val + '</span><span class="settle-kpi-label">' + label + '</span></div>'; }

  // ── Raporty: per klient / per miesiąc / per status (wybrany rok i jednostka) ──
  function renderReports() {
    const box = $("settle-reports"); if (!box) return;
    const year = $("settle-year").value;
    const rows = rowsByBody().filter(a => a.AuditDateStart && String(a.AuditDateStart).substring(0, 4) === year);
    if (!rows.length) { box.innerHTML = '<div class="settle-empty">Brak audytów w ' + escHtml(year) + '.</div>'; return; }
    const agg = (keyFn) => { const m = {}; rows.forEach(a => { const k = keyFn(a); const c = settleCalc(a);
      const o = (m[k] = m[k] || { n: 0, costs: 0, fee: 0, total: 0, open: 0 }); o.n++; o.costs += c.costs; o.fee += c.fee; o.total += c.total; if (settleStatusOf(a) !== "Rozliczony") o.open++; }); return m; };
    const table = (title, m, keyLabel, sortByKey) => {
      const keys = Object.keys(m).sort(sortByKey ? undefined : (x, y) => m[y].total - m[x].total);
      let tc = 0, tf = 0, tt = 0, tn = 0, to = 0;
      const body = keys.map(k => { const o = m[k]; tc += o.costs; tf += o.fee; tt += o.total; tn += o.n; to += o.open;
        return '<tr><td>' + escHtml(k) + '</td><td class="num">' + o.n + '</td><td class="num">' + fmtPLN(o.costs) + '</td><td class="num">' + fmtPLN(o.fee) + '</td><td class="num"><strong>' + fmtPLN(o.total) + '</strong></td><td class="num">' + (o.open ? '<span class="settle-badge open">' + o.open + '</span>' : '—') + '</td></tr>'; }).join("");
      return '<h4 class="settle-h4">' + title + '</h4><div class="table-wrapper settle-table-wrap"><table class="settle-table"><thead><tr><th>' + keyLabel +
        '</th><th class="num">Audyty</th><th class="num">Koszty</th><th class="num">Wynagr.</th><th class="num">Razem</th><th class="num">Nierozl.</th></tr></thead><tbody>' + body +
        '<tr class="settle-sum"><td>SUMA</td><td class="num">' + tn + '</td><td class="num">' + fmtPLN(tc) + '</td><td class="num">' + fmtPLN(tf) + '</td><td class="num"><strong>' + fmtPLN(tt) + '</strong></td><td class="num">' + to + '</td></tr></tbody></table></div>';
    };
    const MIES = ["Sty", "Lut", "Mar", "Kwi", "Maj", "Cze", "Lip", "Sie", "Wrz", "Paź", "Lis", "Gru"];
    const byMonth = agg(a => { const mo = parseInt(String(a.AuditDateStart).substring(5, 7)) - 1; return pad(mo + 1) + " " + MIES[mo]; });
    box.innerHTML =
      table("Wg klienta", agg(a => a.Title || "—"), "Klient", false) +
      table("Wg miesiąca", byMonth, "Miesiąc", true) +
      table("Wg statusu rozliczenia", agg(a => settleStatusLabel(a)), "Status", true);
  }

  function fillYears() {
    const sel = $("settle-year"); if (!sel) return;
    const years = new Set([new Date().getFullYear()]);
    myRows().forEach(a => { if (a.AuditDateStart) years.add(parseInt(String(a.AuditDateStart).substring(0, 4))); });
    const cur = sel.value;
    sel.innerHTML = [...years].filter(y => !isNaN(y)).sort((a, b) => b - a).map(y => '<option value="' + y + '">' + y + '</option>').join("");
    sel.value = cur && [...years].includes(parseInt(cur)) ? cur : String(new Date().getFullYear());
  }

  // ── Konfiguracja kolumn w SharePoint (jednym klikiem) ──
  async function runSetup() {
    const btn = $("settle-setup-btn"), out = $("settle-setup-result");
    btn.disabled = true; btn.textContent = "Tworzę kolumny…"; out.textContent = "";
    try {
      const res = await ensureSettleFields();
      const parts = [];
      if (res.created.length)  parts.push("✅ Utworzono: " + res.created.join(", "));
      if (res.existing.length) parts.push("ℹ️ Już były: " + res.existing.join(", "));
      if (res.errors.length)   parts.push("⚠️ Błędy: " + res.errors.join(" | "));
      out.innerHTML = parts.map(p => "<div>" + escHtml(p) + "</div>").join("");
      if (!res.errors.length) {
        showToast("Kolumny rozliczeń gotowe — przeładowuję dane", "success");
        allAudits = await fetchAllAudits();
        renderTable();
        refreshSetupBox(); renderMonthSummary(); renderReports();
      } else {
        showToast("Część kolumn się nie utworzyła — szczegóły w panelu", "warn");
      }
    } catch (e) {
      out.textContent = "Błąd: " + (e.message || e);
      showToast("Nie udało się utworzyć kolumn: " + (e.message || "").substring(0, 80), "error");
    } finally { btn.disabled = false; btn.textContent = "⚙️ Skonfiguruj kolumny rozliczeń"; }
  }
  // ── Import historycznych rozliczeń z pliku Excel „Rozliczenie audytów" (arkusz „Audyty", kolumny A–P) ──
  let importRows = null, importPlan = null;
  // Daty w pliku bywają tekstem: "22-23.10.2024", "7/14.04.2025", "16.02/05.03.2026", "22.05.2025; 29.05.2025" → bierzemy pierwszy dzień
  function parseExcelDate(v) {
    if (v instanceof Date) return isNaN(v) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
    if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); return d ? new Date(d.y, d.m - 1, d.d) : null; }
    const s = String(v || ""); const y = s.match(/20\d{2}/); if (!y) return null;
    const nums = s.substring(0, y.index).match(/\d{1,2}/g); if (!nums || nums.length < 2) return null;
    const day = parseInt(nums[0]), month = parseInt(nums.length % 2 === 0 ? nums[1] : nums[nums.length - 1]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return new Date(parseInt(y[0]), month - 1, day);
  }
  function parseSettleSheet(wb) {
    const ws = wb.Sheets["Audyty"] || wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, cellDates: true, defval: null });
    const num = v => typeof v === "number" ? r2(v) : (typeof v === "string" && /^\s*[\d.,]+\s*$/.test(v)) ? r2(parseFloat(v.replace(",", "."))) : null;
    const txt = v => v == null ? "" : String(v).trim();
    const out = [];
    for (let i = 2; i < aoa.length; i++) {
      const r = aoa[i]; if (!r || !txt(r[1])) continue;
      const notes = [];
      const km = num(r[8]); if (km == null && txt(r[8])) notes.push(txt(r[8]));     // np. "koszty odniesione do PRJ 902516"
      if (txt(r[6])) notes.push(txt(r[6]));                                          // typ audytu / uwagi
      if (txt(r[15])) notes.push(txt(r[15]));                                        // kolumna P (np. "Rozliczone w miesiącu…")
      const other = r2((num(r[13]) || 0) + (num(r[10]) || 0));                      // other costs + KM calc office
      out.push({ line: i + 1, date: parseExcelDate(r[0]), client: txt(r[1]), prj: txt(r[2]).replace(/\.0$/, ""), program: txt(r[3]),
        basis: txt(r[5]), route: txt(r[7]), km, hotel: num(r[11]), highway: num(r[12]), other: other || null, tickets: num(r[14]), note: notes.join(" — ") });
    }
    return out;
  }
  const normName = s => String(s || "").toLowerCase().replace(/sp\.? ?z ?o\.? ?o\.?|s\.a\.|sp\. ?k\.|sp\. ?j\./g, "").replace(/[^a-z0-9ąćęłńóśźż]/g, "");
  function auditDate(a) { return a.AuditDateStart ? new Date(String(a.AuditDateStart).substring(0, 10) + "T12:00:00") : null; }
  function hasSettleData(a) {
    return ["SettleKm", "SettleHotel", "SettleHighway", "SettleOther", "SettleTickets", "SettleRoute", "SettleFee"].some(k => a[k] != null && a[k] !== "") || settleStatusOf(a) === "Rozliczony";
  }
  // Dopasowanie: PRJ + data (±60 dni, najbliższy termin) → nazwa klienta + data (±14 dni). Każdy audyt użyty raz.
  function findAudit(row, pool, used) {
    const cands = pool.filter(a => !used.has(a.Id) && auditDate(a));
    const pick = (list, maxDays) => { let best = null, bd = Infinity; list.forEach(a => { const d = row.date ? Math.abs((auditDate(a) - row.date) / 86400000) : 0; if (d <= maxDays && d < bd) { best = a; bd = d; } }); return best; };
    let hit = row.prj ? pick(cands.filter(a => String(a.ProjectID || "").trim() === row.prj), 60) : null;
    if (!hit && row.date) { const n = normName(row.client); if (n.length >= 3) hit = pick(cands.filter(a => { const t = normName(a.Title); return t && (t.includes(n) || n.includes(t)); }), 14); }
    return hit;
  }
  function buildImportPlan(rows) {
    const pool = myRows().filter(a => certBodyOf(a) === "CUC");                     // plik dotyczy tylko CU
    const used = new Set(), curYear = new Date().getFullYear(), mark = $("settle-import-mark").checked;
    return rows.map(row => {
      const a = findAudit(row, pool, used);
      if (!a) return { row, kind: "missing" };
      used.add(a.Id);
      if (hasSettleData(a)) return { row, audit: a, kind: "skip" };
      const y = row.date ? row.date.getFullYear() : curYear;
      const settled = (mark && y < curYear) || /rozliczon/i.test(row.note);
      const fields = { SettleRoute: row.route || null, SettleKm: row.km, SettleKmRate: row.km != null ? 1.15 : null, SettleHotel: row.hotel, SettleHighway: row.highway,
        SettleOther: row.other, SettleTickets: row.tickets, SettleFeeBasis: row.basis || null, SettleNote: row.note || null };
      if (settled) fields.SettleStatus = "Rozliczony";
      return { row, audit: a, kind: "write", fields, settled };
    });
  }
  function renderImportPlan(plan) {
    const box = $("settle-import-result"), save = $("settle-import-save");
    const cnt = k => plan.filter(p => p.kind === k).length;
    const fmtD = d => d ? pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() : "?";
    const badge = p => p.kind === "write" ? '<span class="settle-badge ' + (p.settled ? "done" : "open") + '">' + (p.settled ? "zapis → Rozliczony" : "zapis (koszty)") + '</span>'
      : p.kind === "skip" ? '<span class="settle-badge sent">pominięty — ma już dane</span>' : '<span class="settle-badge open">brak audytu w CRM</span>';
    const rowsHtml = plan.map(p => { const c = p.kind === "write" ? settleCalc(p.fields) : null;
      return '<tr class="imp-' + p.kind + '"><td class="num">' + p.row.line + '</td><td>' + fmtD(p.row.date) + '</td><td>' + escHtml(p.row.client) + '</td><td>' + escHtml(p.row.prj) + '</td><td>' +
        (p.audit ? escHtml(p.audit.Title || "") + ' <span class="settle-import-meta">' + String(p.audit.AuditDateStart || "").substring(0, 10) + '</span>' : "—") +
        '</td><td class="num">' + (c ? fmtPLN(c.costs) : "—") + '</td><td>' + badge(p) + '</td></tr>'; }).join("");
    box.innerHTML = '<div class="settle-statusline"><span class="settle-badge done">do zapisu: ' + cnt("write") + '</span> <span class="settle-badge sent">pominięte (mają dane): ' + cnt("skip") +
      '</span> <span class="settle-badge open">bez dopasowania: ' + cnt("missing") + '</span></div>' +
      '<div class="table-wrapper settle-table-wrap settle-import-wrap"><table class="settle-table"><thead><tr><th>Wiersz</th><th>Data</th><th>Klient (Excel)</th><th>PRJ</th><th>Audyt w CRM</th><th class="num">Koszty</th><th>Wynik</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
    save.classList.toggle("hidden", !cnt("write")); save.disabled = false; save.textContent = "💾 Zapisz " + cnt("write") + " rozliczeń";
  }
  function onImportFile(e) {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    if (window.settleFieldsMissing) { showToast("Najpierw skonfiguruj kolumny rozliczeń", "warn"); e.target.value = ""; return; }
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const wb = XLSX.read(ev.target.result, { type: "array", cellDates: true });
        importRows = parseSettleSheet(wb);
        if (!importRows.length) { showToast("Nie znalazłem wierszy w arkuszu „Audyty”", "warn"); return; }
        importPlan = buildImportPlan(importRows); renderImportPlan(importPlan);
      } catch (err) { showToast("Nie udało się odczytać pliku: " + (err.message || err), "error"); }
    };
    reader.readAsArrayBuffer(file);
  }
  async function saveImport() {
    const todo = (importPlan || []).filter(p => p.kind === "write"); if (!todo.length) return;
    const btn = $("settle-import-save"); btn.disabled = true;
    let ok = 0; const fail = [];
    for (let i = 0; i < todo.length; i++) {
      btn.textContent = "Zapisuję " + (i + 1) + "/" + todo.length + "…";
      try { await updateAudit(todo[i].audit.Id, todo[i].fields); ok++; }
      catch (err) { fail.push(todo[i].row.client + ": " + String(err.message || err).substring(0, 80)); }
    }
    btn.classList.add("hidden");
    showToast("✅ Zapisano " + ok + " rozliczeń" + (fail.length ? ", błędy: " + fail.length : ""), fail.length ? "warn" : "success");
    if (fail.length) $("settle-import-result").insertAdjacentHTML("afterbegin", '<div class="settle-setup">Błędy zapisu:<br>' + fail.map(escHtml).join("<br>") + '</div>');
    importPlan = null; importRows = null; $("settle-import-file").value = "";
    allAudits = await fetchAllAudits(); renderTable(); renderMonthSummary(); renderReports();
  }

  function refreshSetupBox() { const b = $("settle-setup-box"); if (b) b.classList.toggle("hidden", !(window.settleFieldsMissing || window.settleRateFieldMissing)); }

  function open() {
    show("settle-overlay");
    const m = $("settle-month"); if (m && !m.value) { const d = new Date(); m.value = d.getFullYear() + "-" + pad(d.getMonth() + 1); }
    fillYears(); refreshSetupBox(); renderMonthSummary(); renderReports();
  }
  function close() { hide("settle-overlay"); }

  function setup() {
    const b = $("btn-settle"); if (b) b.onclick = open;
    const c = $("settle-close"); if (c) c.onclick = close;
    const ov = $("settle-overlay"); if (ov) ov.onclick = e => { if (e.target === ov) close(); };
    const sb = $("settle-setup-btn"); if (sb) sb.onclick = runSetup;
    const ex = $("settle-export-btn"); if (ex) ex.onclick = exportMonth;
    const eo = $("settle-export-open-btn"); if (eo) eo.onclick = exportOpen;
    const pb = $("settle-pdf-btn"); if (pb) pb.onclick = exportPdf;
    BODY_KEYS.concat(["CUC_COMBO", "CUC_EUDR", "CUC_EUDR_DO"]).forEach(bk => { const inp = $("settle-rate-" + bk); if (!inp) return; const r = getDayRates()[bk]; inp.value = r == null ? "" : r;
      inp.onchange = () => { setDayRate(bk, inp.value); renderMonthSummary(); renderReports(); renderTable(); showToast("Stawka dzienna " + (bk === "CUC_COMBO" ? "CU łączony FSC+PEFC" : bk === "CUC_EUDR" ? "EUDR (CU)" : bk === "CUC_EUDR_DO" ? "EUDR DO (CU, za usługę)" : BODY_INFO[bk].label) + " zapisana (na tym urządzeniu)", "success"); }; });
    const mo = $("settle-month"); if (mo) mo.onchange = renderMonthSummary;
    ["settle-period", "settle-done-only"].forEach(id => { const el = $(id); if (el) el.onchange = renderMonthSummary; });
    const bd = $("settle-body-select"); if (bd) bd.onchange = () => { renderMonthSummary(); renderReports(); };
    const ir = $("settle-incl-rejected"); if (ir) ir.onchange = () => { renderMonthSummary(); renderReports(); };
    const yr = $("settle-year"); if (yr) yr.onchange = renderReports;
    const imf = $("settle-import-file"); if (imf) imf.onchange = onImportFile;
    const ims = $("settle-import-save"); if (ims) ims.onclick = saveImport;
    const imm = $("settle-import-mark"); if (imm) imm.onchange = () => { if (importRows) { importPlan = buildImportPlan(importRows); renderImportPlan(importPlan); } };
    const imy = $("settle-import-year"); if (imy) imy.textContent = String(new Date().getFullYear());
  }

  return { setup, open, buildPdf };
})();
window.SettleModule = SettleModule;

// ============================================================
// MODUŁ: WSAD CSV — hurtowe dodawanie wpisów (SGS, CU, zlecenia od spółki)
// Nagłówki jak w pliku „Wsad_Audit_CRM_*.csv"; nowe wpisy → dodaj, istniejące → uzupełnij tylko puste pola.
// ============================================================
const WsadModule = (function () {
  const $ = id => document.getElementById(id);
  let plan = null;

  // CSV ze średnikiem, cudzysłowy "..." z podwojonym "" w środku, pola wieloliniowe
  function parseCsv(text) {
    text = text.replace(/^﻿/, "");
    const first = text.split(/\r?\n/)[0] || "";
    const sep = (first.split(";").length >= first.split(",").length) ? ";" : ",";
    const rows = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cur); cur = ""; }
      else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else if (c !== "\r") cur += c;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(v => String(v).trim() !== ""));
  }
  const norm = s => String(s || "").trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/Ł/g, "L");
  const COLS = { "FIRMA": "title", "JEDNOSTKA CERTYFIKUJACA": "body", "JEDNOSTKA": "body", "NR PRJ": "prj", "PROGRAM": "program", "RODZAJ WPISU": "kind", "TYP AUDYTU": "type",
    "STANDARD": "standard", "ADRES": "address", "MIASTO": "city", "KOD": "postal", "EMAIL KLIENTA": "email", "TELEFON": "phone", "KOMORKA": "mobile", "NOTATKI": "notes",
    "DATA AUDYTU": "date", "LICZBA DNI": "days", "TRYB": "mode", "KWARTAL": "quarter", "ROK": "year", "STATUS": "status" };
  const TYPE_MAP = [[/^RE-?CERT|^RECERT/, "Re-Certification Audit"], [/^CERT/, "Certification Audit"], [/^NADZ|^SURV/, "Surveillance announced"], [/^RE-?ASS|^PONOWN/, "Re-assessment"],
    [/^ROZSZ|^EXT/, "Extension Audit"], [/^MAIN|^GLOWN/, "Main Audit"], [/^OTHER|^INN/, "Other"]];
  function mapType(kind, type) {
    const k = norm(kind); if (k.startsWith("SPOTK")) return "Spotkanie"; if (k.startsWith("SZKOL")) return "Szkolenie";
    const t = norm(type); for (const [re, v] of TYPE_MAP) if (re.test(t)) return v; return String(type || "").trim() || "Other";
  }
  function mapBody(v) { const b = norm(v); return b.startsWith("SGS") ? "SGS" : (b.startsWith("LOGISTIC") || b === "LF") ? "LF" : "CUC"; }
  function mapDate(v) {
    const t = String(v || "").trim(); let m = t.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
    if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : "";
  }
  function toRecords(rows) {
    const hdr = rows[0].map(h => COLS[norm(h)] || null);
    if (!hdr.includes("title") || !hdr.includes("date")) throw new Error("Brak kolumn FIRMA / DATA AUDYTU w nagłówku");
    return rows.slice(1).map((r, i) => {
      const o = {}; hdr.forEach((k, j) => { if (k) o[k] = String(r[j] == null ? "" : r[j]).trim(); });
      const date = mapDate(o.date), status = norm(o.status);
      const rec = {
        Title: o.title, CertBody: mapBody(o.body), Program: o.program || null, AuditType: mapType(o.kind, o.type), Standard: o.standard || null,
        AuditDateStart: date ? safeDate(date) : null, AuditDays: parseFloat(String(o.days || "").replace(",", ".")) || 1,
        AuditMode: /online|zdal/i.test(o.mode || "") ? "Online" : "On-site",
        AuditStatus: ["PLANNED", "SCHEDULED", "DONE", "REJECTED", "CHANGE"].includes(status) ? status : (status === "INVOICE" || /^ZAPLAN/.test(status)) ? "SCHEDULED" : "PLANNED",
        Proforma: "Brak", Address: o.address || null, City: o.city || null, PostalCode: o.postal || null, ClientEmail: o.email || null, Phone: o.phone || null, Mobile: o.mobile || null,
        Quarter: /^Q[1-4]$/i.test(o.quarter || "") ? o.quarter.toUpperCase() : (date ? detectQuarter(date) : null),
        Year: parseInt(o.year) || (date ? parseInt(date.substring(0, 4)) : new Date().getFullYear()),
        AuditorName: MY_AUDITOR, Notes: o.notes || null,
      };
      return { line: i + 2, rec, prj: o.prj || "", date };
    }).filter(x => x.rec.Title);
  }
  const nameKey = s => String(s || "").toLowerCase().replace(/sp\.? ?z ?o\.? ?o\.?|s\.a\./g, "").replace(/[^a-z0-9ąćęłńóśźż]/g, "");
  function findExisting(x) {
    const d = x.date ? new Date(x.date + "T12:00:00") : null;
    return (allAudits || []).find(a => bodyKey(a) === x.rec.CertBody
      && ((x.prj && String(a.ProjectID || "").trim() === x.prj) || nameKey(a.Title) === nameKey(x.rec.Title))
      && (!d || !a.AuditDateStart || Math.abs(new Date(String(a.AuditDateStart).substring(0, 10) + "T12:00:00") - d) / 86400000 <= 45));
  }
  const FILL = ["Program", "AuditType", "Standard", "Address", "City", "PostalCode", "ClientEmail", "Phone", "Mobile", "Notes", "AuditDays", "AuditDateStart", "Quarter", "Year"];
  function buildPlan(items) {
    return items.map(x => {
      const ex = findExisting(x);
      if (!ex) return { x, kind: "add" };
      const fields = {}; FILL.forEach(k => { if ((ex[k] == null || ex[k] === "") && x.rec[k] != null && x.rec[k] !== "") fields[k] = x.rec[k]; });
      if ((ex.ProjectID == null || ex.ProjectID === "") && x.prj) fields.ProjectID = x.prj;
      return Object.keys(fields).length ? { x, kind: "fill", ex, fields } : { x, kind: "same", ex };
    });
  }
  function render() {
    const cnt = k => plan.filter(p => p.kind === k).length;
    const badge = p => p.kind === "add" ? '<span class="settle-badge done">nowy wpis</span>' : p.kind === "fill" ? '<span class="settle-badge sent">uzupełnię: ' + Object.keys(p.fields).length + ' pól</span>' : '<span class="settle-badge open">już jest, bez zmian</span>';
    $("wsad-result").innerHTML = '<div class="settle-statusline"><span class="settle-badge done">nowe: ' + cnt("add") + '</span> <span class="settle-badge sent">do uzupełnienia: ' + cnt("fill") + '</span> <span class="settle-badge open">bez zmian: ' + cnt("same") + '</span></div>' +
      '<div class="table-wrapper settle-table-wrap settle-import-wrap"><table class="settle-table"><thead><tr><th>Wiersz</th><th>Data</th><th>Firma</th><th>Jedn.</th><th>Nr PRJ</th><th>Program</th><th>Typ</th><th class="num">Dni</th><th>Wynik</th></tr></thead><tbody>' +
      plan.map(p => '<tr class="imp-' + (p.kind === "same" ? "missing" : "write") + '"><td class="num">' + p.x.line + '</td><td>' + (p.x.date ? formatDate(p.x.date) : "?") + '</td><td>' + escHtml(p.x.rec.Title) + '</td><td>' + escHtml(BODY_INFO[p.x.rec.CertBody].label) +
        '</td><td>' + escHtml(p.x.prj) + '</td><td>' + escHtml(p.x.rec.Program || "") + '</td><td>' + escHtml(shortType(p.x.rec.AuditType)) + '</td><td class="num">' + p.x.rec.AuditDays + '</td><td>' + badge(p) + '</td></tr>').join("") + '</tbody></table></div>';
    const n = cnt("add") + cnt("fill"); const b = $("wsad-save"); b.classList.toggle("hidden", !n); b.disabled = false; b.textContent = "💾 Zapisz " + n + " wpisów";
  }
  function onFile(e) {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => { try { plan = buildPlan(toRecords(parseCsv(String(ev.target.result)))); if (!plan.length) { showToast("Plik nie zawiera wierszy z danymi", "warn"); return; } render(); }
      catch (err) { showToast("Nie udało się odczytać CSV: " + (err.message || err), "error"); } };
    reader.readAsText(file, "utf-8");
  }
  // Nr PRJ bywa tekstowy (np. PL/KZR/BIO-704). Jeśli kolumna ProjectID w SharePoint jest liczbowa i odrzuci tekst, numer trafia na początek notatek.
  async function writeWithPrj(prj, base, send) {
    if (!prj) return send(base);
    const asNum = /^\d+$/.test(prj) ? parseInt(prj, 10) : prj;
    try { return await send(Object.assign({}, base, { ProjectID: asNum })); }
    catch (e) { const f = Object.assign({}, base); delete f.ProjectID; f.Notes = "Nr PRJ: " + prj + (base.Notes ? "\n" + base.Notes : ""); return send(f); }
  }
  async function save() {
    const todo = (plan || []).filter(p => p.kind !== "same"); if (!todo.length) return;
    const btn = $("wsad-save"); btn.disabled = true; let ok = 0; const fail = [];
    for (let i = 0; i < todo.length; i++) {
      const p = todo[i]; btn.textContent = "Zapisuję " + (i + 1) + "/" + todo.length + "…";
      try {
        if (p.kind === "add") await writeWithPrj(p.x.prj, p.x.rec, f => addAudit(f));
        else { const f = Object.assign({}, p.fields); const prj = f.ProjectID; delete f.ProjectID; if (!f.Notes && prj) f.Notes = p.ex.Notes || null;
          await writeWithPrj(prj, f, ff => updateAudit(p.ex.Id, ff)); }
        ok++;
      } catch (err) { fail.push(p.x.rec.Title + ": " + String(err.message || err).substring(0, 90)); }
    }
    btn.classList.add("hidden");
    showToast("✅ Zapisano " + ok + " wpisów" + (fail.length ? ", błędy: " + fail.length : ""), fail.length ? "warn" : "success");
    $("wsad-result").innerHTML = fail.length ? '<div class="settle-setup">Błędy zapisu:<br>' + fail.map(escHtml).join("<br>") + '</div>' : '<div class="settle-empty">Zapisano. Wpisy są już w tabeli audytów.</div>';
    plan = null; $("wsad-file").value = "";
    allAudits = await fetchAllAudits(); renderTable();
  }
  function setup() { const f = $("wsad-file"); if (f) f.onchange = onFile; const b = $("wsad-save"); if (b) b.onclick = save; }
  return { setup, parseCsv, toRecords, buildPlan };
})();
window.WsadModule = WsadModule;

// ============================================================
// MODUŁ: FINANSE — plan finansowy (prognoza) i rozliczenia (wykonanie) per miesiąc i zleceniodawca
// Kategorie: done = Rozliczony · sent = Wysłany do zleceniodawcy · open = wykonane (DONE) nierozliczone ·
//            plan = SCHEDULED (prognoza twarda) · tent = PLANNED (wstępnie). Spotkania: tylko koszty.
// ============================================================
const FinanceModule = (function () {
  const $ = id => document.getElementById(id);
  const MIES = ["Sty", "Lut", "Mar", "Kwi", "Maj", "Cze", "Lip", "Sie", "Wrz", "Paź", "Lis", "Gru"];
  const MIES_FULL = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
  const CATS = ["done", "sent", "open", "late", "plan", "tent", "unsched"];
  const CAT_LABEL = { done: "Rozliczone", sent: "Wysłane", open: "Do rozliczenia", late: "Odbyte bez DONE", plan: "Zaplanowane (SCHEDULED)", tent: "Wstępnie (PLANNED)", unsched: "Do zaplanowania" };
  const todayKey = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  // Audyt z datą w przeszłości, który wciąż ma status PLANNED/SCHEDULED/CHANGE — ktoś zapomniał przestawić na DONE/REJECTED.
  // Nie wlicza się do prognozy (Michał 2026-10-07: „to teraz jest bardzo mylące”).
  // Granica = koniec audytu: start + (dni audytowe zaokrąglone w górę) − 1; audyt 5-dniowy trwający dziś nie jest zaległy
  function endKey(a) {
    const d = String(dateOf(a) || "").substring(0, 10); if (!d) return "";
    const days = Math.max(1, Math.ceil(settleNum(a.AuditDays) || 1));
    const e = new Date(d + "T12:00:00"); e.setDate(e.getDate() + days - 1);
    return e.getFullYear() + "-" + String(e.getMonth() + 1).padStart(2, "0") + "-" + String(e.getDate()).padStart(2, "0");
  }
  // „Zaległy” tylko gdy jest data audytu LF (audyt miał się odbyć). Sama minięta data CU bez terminu LF = „do zaplanowania”, nie zaległy status (Michał 2026-11-05)
  function isPastOpen(a) { const e = endKey(a); return e && e < todayKey() && ["PLANNED", "SCHEDULED", "CHANGE"].includes(a.AuditStatus) && settleStatusOf(a) === "Nierozliczony"; }
  function isLate(a) { return !!a.AuditDateStart && isPastOpen(a); }
  function isUnscheduled(a) { return !a.AuditDateStart && isPastOpen(a); }
  let body = "all", selMonth = null;
  // Filtry (maksymalna segregacja): lata, miesiące, kwartały, programy, kategorie, rodzaj wpisu — wielokrotny wybór
  const F = { year: [String(new Date().getFullYear())], month: [], quarter: [], program: [], cat: [], kind: [] };
  const F_LABEL = { year: "Rok", month: "Miesiąc", quarter: "Kwartał", program: "Program", cat: "Kategoria", kind: "Rodzaj" };
  const KIND_OPTS = [["Audyt", "Audyt"], ["Spotkanie", "Spotkanie"], ["Szkolenie", "Szkolenie"]];
  function yearsAvailable() { const ys = new Set([new Date().getFullYear()]); (allAudits || []).forEach(a => { const d = periodOf(a); if (d) ys.add(parseInt(String(d).substring(0, 4))); }); return [...ys].filter(y => !isNaN(y)).sort((a, b) => b - a).map(String); }
  function programsAvailable() { const ps = new Set(); (allAudits || []).forEach(a => programsOf(a).forEach(p => ps.add(p))); return [...ps].sort(); }
  function options(key) {
    if (key === "year") return yearsAvailable().map(y => [y, y]);
    if (key === "month") return MIES_FULL.map((m, i) => [String(i + 1).padStart(2, "0"), String(i + 1).padStart(2, "0") + " " + MIES[i]]);
    if (key === "quarter") return ["Q1", "Q2", "Q3", "Q4"].map(q => [q, q]);
    if (key === "program") return programsAvailable().map(p => [p, p]);
    if (key === "cat") return CATS.map(c => [c, CAT_LABEL[c]]);
    return KIND_OPTS;
  }
  function renderFilters() {
    const box = $("fin-filters"); if (!box) return;
    box.innerHTML = Object.keys(F).map(key => {
      const sel = F[key]; const lbl = sel.length === 0 ? F_LABEL[key] : sel.length === 1 ? (options(key).find(o => o[0] === sel[0]) || [sel[0], sel[0]])[1] : F_LABEL[key] + " (" + sel.length + ")";
      return `<div class="filter-multi-wrap" data-key="${key}"><button class="filter-select filter-multi-btn${sel.length ? " filter-multi-active" : ""}" type="button">${escHtml(lbl)}</button>
        <div class="filter-multi-panel hidden${key === "month" ? " cols" : ""}">${options(key).map(([v, l]) => `<label class="filter-multi-opt"><input type="checkbox" value="${escHtml(v)}"${sel.includes(v) ? " checked" : ""}> ${escHtml(l)}</label>`).join("")}</div></div>`; }).join("");
    box.querySelectorAll(".filter-multi-wrap").forEach(w => {
      const key = w.dataset.key, btn = w.querySelector("button"), panel = w.querySelector(".filter-multi-panel");
      btn.onclick = e => { e.stopPropagation(); const open = !panel.classList.contains("hidden"); box.querySelectorAll(".filter-multi-panel").forEach(p => p.classList.add("hidden")); if (!open) panel.classList.remove("hidden"); };
      panel.onclick = e => e.stopPropagation();
      panel.querySelectorAll("input").forEach(cb => cb.onchange = () => { F[key] = [...panel.querySelectorAll("input:checked")].map(i => i.value); selMonth = null; render(); const w2 = $("fin-filters").querySelector(`[data-key="${key}"] .filter-multi-panel`); if (w2) w2.classList.remove("hidden"); });
    });
  }
  document.addEventListener("click", () => { const b = $("fin-filters"); if (b) b.querySelectorAll(".filter-multi-panel").forEach(p => p.classList.add("hidden")); });
  function passes(a) {
    const d = String(periodOf(a)); const y = d.substring(0, 4), m = d.substring(5, 7), q = "Q" + (Math.floor((parseInt(m) - 1) / 3) + 1);
    if (F.year.length && !F.year.includes(y)) return false;
    if (F.month.length && !F.month.includes(m)) return false;
    if (F.quarter.length && !F.quarter.includes(q)) return false;
    if (F.program.length && !F.program.some(p => hasProgram(a, p))) return false;
    if (F.cat.length && !F.cat.includes(catOf(a))) return false;
    if (F.kind.length && !F.kind.includes(kindOf(a))) return false;
    return true;
  }
  const yearLabel = () => F.year.length ? F.year.slice().sort().join(", ") : "wszystkie lata";

  function catOf(a) {
    const st = a.AuditStatus, ss = settleStatusOf(a);
    if (ss === "Rozliczony") return "done";
    if (ss === "Wysłany do CU") return "sent";
    if (st === "DONE") return "open";
    if (isLate(a)) return "late";
    if (isUnscheduled(a)) return "unsched";
    if (st === "SCHEDULED" || st === "CHANGE") return "plan";
    if (st === "PLANNED") return "tent";
    return null;                                   // REJECTED i inne — poza finansami
  }
  function dateOf(a) { return a.AuditDateStart || a.PlannedCUDate || null; }
  // Okres w finansach (rok, miesiąc): przeniesione rozliczenie liczy się w swoim miesiącu, data na liście zostaje prawdziwa
  function periodOf(a) { return a.SettleMonth ? a.SettleMonth + "-01" : dateOf(a); }
  function rows() {
    return (allAudits || []).filter(a => a.AuditorName === MY_AUDITOR && dateOf(a) && (body === "all" || bodyKey(a) === body) && catOf(a) && passes(a));
  }
  const r2 = x => Math.round((x || 0) * 100) / 100;
  function agg(list) {
    const o = { n: 0, days: 0, fee: 0, costs: 0, total: 0 };
    list.forEach(a => { const c = settleCalc(a); o.n++; if (feeEligible(a)) o.days += settleNum(a.AuditDays); o.fee += c.fee; o.costs += c.costs; o.total += c.total; });
    ["days", "fee", "costs", "total"].forEach(k => o[k] = r2(o[k]));
    return o;
  }
  const money = n => fmtPLN(n);
  const dni = d => (Number.isInteger(d) ? d : d.toFixed(2).replace(".", ",")) + (d === 1 ? " dzień" : " dni");

  // ── Plan finansowy (Michał 2026-11-05): 4 liczby, kompaktowe „do zrobienia”, czytelny wykres, tabela miesięcy z narastająco ──
  // Grupy planu: zarobione (rozliczone + wysłane), do rozliczenia (DONE), zaplanowane (SCHEDULED), wstępnie (PLANNED)
  const GROUPS = [
    { key: "earned", cats: ["done", "sent"], label: "Zarobione", hint: "rozliczone i wysłane do zleceniodawcy" },
    { key: "open",   cats: ["open"],         label: "Do rozliczenia", hint: "wykonane (DONE), jeszcze nierozliczone" },
    { key: "plan",   cats: ["plan"],         label: "Zaplanowane", hint: "termin potwierdzony (SCHEDULED)" },
    { key: "tent",   cats: ["tent"],         label: "Wstępnie", hint: "z planu CU, termin niepotwierdzony (PLANNED)" },
  ];
  const inGroup = (g, a) => g.cats.includes(catOf(a));
  const inPlan = a => GROUPS.some(g => inGroup(g, a));
  const tys = v => (v / 1000).toLocaleString("pl-PL", { maximumFractionDigits: 1 }) + " tys.";
  // Podział wg zleceniodawcy do dymka (title), gdy widok „Wszyscy”
  const splitTitle = list => body !== "all" ? "" : BODY_KEYS.map(k => { const o = agg(list.filter(a => bodyKey(a) === k)); return o.n ? BODY_INFO[k].label + ": " + money(o.fee) : ""; }).filter(Boolean).join("\n");
  function renderKpis(all) {
    const box = $("fin-kpis"); if (!box) return;
    const tile = (cls, label, list, sub) => { const o = agg(list);
      return `<div class="fin-kpi ${cls}" title="${escHtml(splitTitle(list))}"><span class="k-label">${label}</span><span class="k-val">${money(o.fee)}</span><span class="k-sub">${sub(o)}</span></div>`; };
    const g = key => all.filter(a => inGroup(GROUPS.find(x => x.key === key), a));
    const earned = g("earned"), plan = all.filter(a => ["plan", "tent"].includes(catOf(a))), planAll = all.filter(inPlan);
    const done = agg(earned.filter(a => catOf(a) === "done")), sched = agg(g("plan"));
    box.innerHTML =
      tile("done", "Zarobione", earned, o => `${o.n} audytów · w tym rozliczone ${money(done.fee)}`) +
      tile("open", "Do rozliczenia", g("open"), o => `${o.n} wykonanych · koszty ${money(o.costs)}`) +
      tile("plan", "Zaplanowane", plan, o => `${o.n} audytów · potwierdzone ${money(sched.fee)}`) +
      tile("total", "Plan " + escHtml(yearLabel()), planAll, o => `${dni(o.days)} · z kosztami ${money(o.total)}`);
  }
  function monthData(all) {
    return Array.from({ length: 12 }, (_, m) => { const inM = all.filter(a => parseInt(String(periodOf(a)).substring(5, 7)) - 1 === m);
      const d = { m, all: agg(inM.filter(inPlan)), g: {} }; GROUPS.forEach(g => d.g[g.key] = agg(inM.filter(a => inGroup(g, a)))); return d; });
  }
  function renderChart(md) {
    const box = $("fin-chart"); if (!box) return;
    const W = 760, H = 260, L = 56, R = 10, T = 22, B = 30, pw = W - L - R, ph = H - T - B;
    const sum = d => GROUPS.reduce((s, g) => s + d.g[g.key].fee, 0);
    const max = Math.max(1, ...md.map(sum));
    const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : max / Math.pow(10, Math.floor(Math.log10(max))) > 2 ? 1 : 0.5);
    const top = Math.ceil(max / step) * step;
    const y = v => T + ph - (v / top) * ph;
    const cw = pw / 12, bw = Math.min(40, cw * 0.66);
    const now = new Date(), nowM = F.year.length === 1 && F.year[0] === String(now.getFullYear()) ? now.getMonth() : -1;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Plan finansowy: wynagrodzenie wg miesięcy">`;
    for (let v = 0; v <= top + 1e-6; v += step) svg += `<line class="axis" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="lbl" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v ? tys(v) : "0"}</text>`;
    md.forEach(d => { const x0 = L + d.m * cw, x = x0 + (cw - bw) / 2;
      if (selMonth === d.m) svg += `<rect class="sel-bg" x="${x0}" y="${T - 6}" width="${cw}" height="${ph + 6}" rx="4"/>`;
      if (d.m === nowM) svg += `<line class="now-line" x1="${x0 + cw / 2}" x2="${x0 + cw / 2}" y1="${T - 6}" y2="${T + ph}"/>`;
      let acc = 0;
      GROUPS.forEach(g => { const v = d.g[g.key].fee; if (!v) return; const h = (v / top) * ph; acc += v; svg += `<rect class="bar ${g.key}" data-m="${d.m}" x="${x}" y="${y(acc)}" width="${bw}" height="${Math.max(h, 1.5)}" rx="2"><title>${MIES_FULL[d.m]} · ${g.label}: ${money(v)}</title></rect>`; });
      if (acc) svg += `<text class="val" x="${x + bw / 2}" y="${y(acc) - 5}" text-anchor="middle">${tys(acc)}</text>`;
      svg += `<text class="lbl${selMonth === d.m || d.m === nowM ? " sel" : ""}" x="${x0 + cw / 2}" y="${H - 9}" text-anchor="middle">${MIES[d.m]}</text>`;
      svg += `<rect class="hit" data-m="${d.m}" x="${x0}" y="${T}" width="${cw}" height="${ph + B}" fill="transparent"><title>${MIES_FULL[d.m]}: ${money(acc)}</title></rect>`; });
    svg += "</svg>"; box.innerHTML = svg;
    box.querySelectorAll("rect[data-m]").forEach(r => r.onclick = () => selectMonth(parseInt(r.dataset.m)));
    const lg = $("fin-legend"); if (lg) { const tot = {}; GROUPS.forEach(g => tot[g.key] = md.reduce((s, d) => s + d.g[g.key].fee, 0));
      lg.innerHTML = GROUPS.map(g => `<span title="${escHtml(g.hint)}"><i class="fin-sw ${g.key}"></i> ${g.label} <b>${money(tot[g.key])}</b></span>`).join("") + (nowM >= 0 ? `<span><i class="fin-sw now"></i> bieżący miesiąc</span>` : ""); }
  }
  function renderTable(md) {
    const t = $("fin-table"); if (!t) return;
    const nowM = F.year.length === 1 && F.year[0] === String(new Date().getFullYear()) ? new Date().getMonth() : -1;
    const head = `<thead><tr><th>Miesiąc</th>${GROUPS.map(g => `<th class="num" title="${escHtml(g.hint)}">${g.label}</th>`).join("")}<th class="num">Razem</th><th class="num">Narastająco</th><th class="num">Dni</th><th class="num">Koszty</th></tr></thead>`;
    let cum = 0; const tot = { fee: 0, days: 0, costs: 0, g: {} }; GROUPS.forEach(g => tot.g[g.key] = 0);
    const rows_ = md.map(d => { cum += d.all.fee; if (!d.all.n) return "";
      tot.fee += d.all.fee; tot.days += d.all.days; tot.costs += d.all.costs; GROUPS.forEach(g => tot.g[g.key] += d.g[g.key].fee);
      const cls = ["m", selMonth === d.m ? "sel" : "", d.m === nowM ? "now" : "", nowM >= 0 && d.m > nowM ? "future" : ""].filter(Boolean).join(" ");
      return `<tr class="${cls}" data-m="${d.m}"><td>${MIES_FULL[d.m]}${d.m === nowM ? " <small>(teraz)</small>" : ""}</td>${GROUPS.map(g => `<td class="num">${d.g[g.key].fee ? money(d.g[g.key].fee) : "—"}</td>`).join("")}<td class="num"><strong>${money(d.all.fee)}</strong></td><td class="num">${money(cum)}</td><td class="num">${r2(d.all.days)}</td><td class="num">${money(d.all.costs)}</td></tr>`; }).join("");
    t.innerHTML = head + "<tbody>" + (rows_ || `<tr><td colspan="9" class="settle-empty">Brak pozycji dla wybranych filtrów.</td></tr>`) +
      (tot.fee || tot.days ? `<tr class="total"><td>Razem</td>${GROUPS.map(g => `<td class="num">${money(tot.g[g.key])}</td>`).join("")}<td class="num">${money(tot.fee)}</td><td class="num">—</td><td class="num">${r2(tot.days)}</td><td class="num">${money(tot.costs)}</td></tr>` : "") + "</tbody>";
    t.querySelectorAll("tr.m").forEach(tr => tr.onclick = () => selectMonth(parseInt(tr.dataset.m)));
  }
  // „Do zrobienia”: zwinięte liczniki; rozwinięcie pokazuje listy z szybkimi akcjami
  function renderLate(all) {
    const box = $("fin-late"); if (!box) return;
    const byDate = (x, y) => String(dateOf(x)).localeCompare(String(dateOf(y)));
    const late = all.filter(a => catOf(a) === "late").sort(byDate), uns = all.filter(a => catOf(a) === "unsched").sort(byDate);
    if (!late.length && !uns.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    const open = box.dataset.open ? box.dataset.open.split(",") : [];
    const pl = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? few : many;
  const row = (a, acts) => `<div class="fin-list-row late" data-id="${a.Id}"><span class="d">${formatDate(dateOf(a))}</span><span class="t">${escHtml(a.Title || "—")}<small>${bodyLabel(a)} · ${escHtml(a.Program || "")} · ${statusLabel(a.AuditStatus)}${a.AuditDateStart ? "" : " · data CU"}</small></span><span class="fin-late-actions">${acts}</span></div>`;
    const sec = (key, title, hint, list, acts) => !list.length ? "" : `<details class="fin-todo-item" data-key="${key}"${open.includes(key) ? " open" : ""}><summary><b>${title}</b><span>${hint}</span></summary>${list.map(a => row(a, acts(a))).join("")}</details>`;
    box.classList.remove("hidden");
    box.innerHTML = `<div class="fin-todo-head">Do zrobienia</div>` +
      sec("late", `⚠ ${late.length} ${pl(late.length, "audyt odbył się", "audyty odbyły się", "audytów odbyło się")}, brak statusu DONE`, "Nie wliczam ich do planu. Ustaw DONE albo REJECTED.", late,
        a => `<button class="btn-ghost sm" data-act="DONE" data-id="${a.Id}">✓ DONE</button><button class="btn-ghost sm danger" data-act="REJECTED" data-id="${a.Id}">REJECTED</button>`) +
      sec("unsched", `📅 ${uns.length} ${pl(uns.length, "pozycja", "pozycje", "pozycji")} z planu CU bez terminu LF`, "Termin CU minął, a audyt nie ma daty. Otwórz i ustaw termin albo REJECTED.", uns,
        a => `<button class="btn-ghost sm" data-open="${a.Id}">Ustaw termin</button><button class="btn-ghost sm danger" data-act="REJECTED" data-id="${a.Id}">REJECTED</button>`);
    box.querySelectorAll("details").forEach(d => d.ontoggle = () => { box.dataset.open = [...box.querySelectorAll("details[open]")].map(x => x.dataset.key).join(","); });
    box.querySelectorAll(".fin-list-row .t, .fin-list-row .d").forEach(el => el.onclick = () => openModal(parseInt(el.parentElement.dataset.id)));
    box.querySelectorAll("button[data-open]").forEach(b => b.onclick = e => { e.stopPropagation(); openModal(parseInt(b.dataset.open)); enterEditMode(); });
    box.querySelectorAll("button[data-act]").forEach(b => b.onclick = async e => { e.stopPropagation(); const id = parseInt(b.dataset.id), a = (allAudits || []).find(x => x.Id === id); if (!a) return;
      b.disabled = true; try { const prev = a.AuditStatus; await updateAudit(id, { AuditStatus: b.dataset.act }); a.AuditStatus = b.dataset.act; showToast((a.Title || "") + " → " + b.dataset.act, "success"); render(); window.renderTable(); await cancelIfRejected(a, prev); }
      catch (err) { b.disabled = false; showToast("Nie udało się zmienić statusu: " + (err.message || err), "error"); } });
  }
  function renderMonthList(all) {
    const box = $("fin-month-list"), ttl = $("fin-month-title"); if (!box) return;
    if (selMonth == null) { ttl.textContent = "Audyty w miesiącu"; box.className = "settle-empty"; box.textContent = "Wybierz miesiąc na wykresie lub w tabeli."; return; }
    const its = all.filter(a => parseInt(String(periodOf(a)).substring(5, 7)) - 1 === selMonth).sort((x, y) => String(dateOf(x)).localeCompare(String(dateOf(y))));
    ttl.textContent = `Audyty — ${MIES_FULL[selMonth]} ${yearLabel()} (${its.length})`; box.className = "";
    box.innerHTML = its.map(a => { const c = settleCalc(a), cat = catOf(a);
      return `<div class="fin-list-row" data-id="${a.Id}"><span class="d">${formatDate(dateOf(a))}</span><span class="t">${escHtml(a.Title || "—")}<small>${bodyLabel(a)} · ${escHtml(a.Program || "")}${isMeeting(a) ? " · " + escHtml(a.AuditType) : " · " + (settleNum(a.AuditDays) || "?") + " dni"} · <span class="fin-sw ${cat}" style="width:8px;height:8px;vertical-align:middle"></span> ${CAT_LABEL[cat]}</small></span><span class="n hide-m">koszty ${money(c.costs)}</span><span class="n"><strong>${money(c.fee)}</strong></span></div>`; }).join("") || '<div class="settle-empty">Brak pozycji.</div>';
    box.querySelectorAll(".fin-list-row").forEach(r => r.onclick = () => openModal(parseInt(r.dataset.id)));
  }
  function selectMonth(m) { selMonth = (selMonth === m) ? null : m; render(); }
  function render() {
    const all = rows(); renderFilters();
    renderKpis(all); renderLate(all); const md = monthData(all); renderChart(md); renderTable(md); renderMonthList(all);
  }
  function setup() {
    const c = $("fin-clear"); if (c) c.onclick = () => { Object.keys(F).forEach(k => F[k] = []); F.year = [String(new Date().getFullYear())]; body = "all"; document.querySelectorAll("#fin-body-switch .op-view-btn").forEach(x => x.classList.toggle("active", x.dataset.body === "all")); selMonth = null; render(); };
    document.querySelectorAll("#fin-body-switch .op-view-btn").forEach(b => b.onclick = () => { body = b.dataset.body; document.querySelectorAll("#fin-body-switch .op-view-btn").forEach(x => x.classList.toggle("active", x === b)); render(); });
    const t = $("fin-tools"); if (t) t.onclick = () => SettleModule.open();
  }
  return { setup, render, catOf, agg, CATS, CAT_LABEL };
})();
window.FinanceModule = FinanceModule;

// ============================================================
// MODUŁ: CERTYFIKATY — ważność certyfikatów klientów i planowanie audytu przed wygaśnięciem (Michał 2026-11-09)
// Jeden wpis = klient × system. Audyt musi się odbyć najpóźniej BUFFER dni przed końcem ważności.
// ============================================================
let allCerts = [];
const CertModule = (function () {
  const $ = id => document.getElementById(id);
  const BUFFER = 20;
  const SCHEMES = [
    { key: "FSC",      label: "FSC",      url: "https://search.fsc.org/en/" },
    { key: "PEFC",     label: "PEFC",     url: "https://pefc.org/find-certified" },
    { key: "KZR INiG", label: "KZR INiG", url: "https://kzr.inig.eu/certyfikacja/wydane-certyfikaty/" },
    { key: "SURE",     label: "SURE-EU",  url: "https://certification.sure-system.org/SearchVerifications" },
  ];
  const schemeInfo = k => SCHEMES.find(x => x.key === k) || { key: k, label: k, url: "" };
  // Program audytu → systemy certyfikatów (audyt łączony FSC+PEFC = oba)
  const schemesOf = a => programsOf(a).map(p => { const k = normProgramKey(p); return k === "FSC" ? "FSC" : k === "PEFC" ? "PEFC" : k.startsWith("KZR") ? "KZR INiG" : k.startsWith("SURE") ? "SURE" : null; }).filter(Boolean);
  const normTitle = t => String(t || "").toLowerCase().replace(/[^a-ząćęłńóśźż0-9]/g, "");
  const prjOf = v => { const n = parseInt(String(v || "").replace(/\D/g, ""), 10); return isNaN(n) ? "" : String(n); };
  const clientKey = (prj, title) => prjOf(prj) ? "P" + prjOf(prj) : "T" + normTitle(title).slice(0, 24);
  const keyOf = (prj, title, scheme) => clientKey(prj, title) + "|" + scheme;
  const d10 = v => String(v || "").substring(0, 10);
  const DAY = 86400000;
  const addDays = (k, n) => { const d = new Date(k + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().substring(0, 10); };
  const daysTo = k => Math.round((new Date(k + "T12:00:00") - new Date(todayK() + "T12:00:00")) / DAY);
  const todayK = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  let inited = false, editing = null, formSnap = null;

  function auditsFor(c) {
    const pk = prjOf(c.ProjectID), tk = normTitle(c.Title);
    return (allAudits || []).filter(a => a.AuditStatus !== "REJECTED" && schemesOf(a).includes(c.Scheme)
      && ((pk && prjOf(a.ProjectID) === pk) || normTitle(a.Title) === tk));   // PRJ albo nazwa (ręczne wpisy bywają bez PRJ)
  }
  // Status certyfikatu → { level: ok|warn|danger|none, text, next }
  function statusOf(c) {
    const tk = todayK(), vt = d10(c.ValidTo);
    if (!vt) return { level: "none", text: "Brak danych o ważności" };
    const deadline = addDays(vt, -BUFFER);
    const cand = auditsFor(c).map(a => ({ a, d: d10(a.AuditDateStart || a.PlannedCUDate), lf: !!a.AuditDateStart }))
      .filter(x => x.d && x.d > addDays(vt, -330) && x.d <= addDays(vt, 120)).sort((x, y) => x.d.localeCompare(y.d));
    const next = cand[0] || null;
    const rs = String(c.RegistryStatus || "").toLowerCase();
    if (rs === "zawieszony" || rs === "wycofany") return { level: "danger", text: "Certyfikat " + rs + " w bazie", next };
    if (next && next.a.AuditStatus === "DONE") return { level: vt < tk ? "update" : "ok", text: "Audyt wykonany " + formatDate(next.d) + (vt < tk ? ", wpisz datę nowego certyfikatu" : ""), next };
    if (vt < tk) return { level: "danger", text: "Wygasł " + formatDate(vt) + (next ? ", audyt " + formatDate(next.d) : ", brak audytu"), next };
    if (next && next.lf) {
      if (next.d > vt) return { level: "danger", text: "Audyt " + formatDate(next.d) + " po wygaśnięciu", next };
      if (next.d > deadline) return { level: "warn", text: "Audyt " + formatDate(next.d) + " za późno, termin do " + formatDate(deadline), next };
      return { level: "ok", text: "Audyt " + formatDate(next.d) + " przed terminem", next };
    }
    const left = daysTo(deadline);
    if (next) return left <= 60 ? { level: "warn", text: "Termin CU " + formatDate(next.d) + ", ustaw datę audytu do " + formatDate(deadline), next } : { level: "ok", text: "W planie CU " + formatDate(next.d), next };
    if (left < 0) return { level: "danger", text: "Minął termin audytu (" + formatDate(deadline) + ")", next };
    if (left <= 60) return { level: "warn", text: "Zaplanuj audyt do " + formatDate(deadline) + " (" + left + " dni)", next };
    return { level: "ok", text: "Ważny, audyt do " + formatDate(deadline), next };
  }
  // Wiersze: certyfikaty z listy + klienci z moich audytów bez wpisu certyfikatu („Brak danych”)
  function rowsAll() {
    const rows = (allCerts || []).map(c => Object.assign({ _cert: true }, c));
    const have = new Set(rows.map(c => keyOf(c.ProjectID, c.Title, c.Scheme)));
    const y0 = String(new Date().getFullYear() - 1);
    (allAudits || []).filter(a => a.AuditorName === MY_AUDITOR && a.AuditStatus !== "REJECTED" && d10(a.AuditDateStart || a.PlannedCUDate) >= y0).forEach(a => {
      schemesOf(a).forEach(sc => { const k = keyOf(a.ProjectID, a.Title, sc); if (have.has(k)) return; have.add(k);
        rows.push({ _cert: false, Title: a.Title, ProjectID: a.ProjectID ? String(a.ProjectID) : "", Scheme: sc, CertBody: certBodyOf(a) }); });
    });
    return rows.map(r => Object.assign(r, { _st: statusOf(r) }));
  }
  // Wymagające uwagi (Pulpit): do zaplanowania, za późno, wygasłe, zawieszone
  function attention() { return rowsAll().filter(r => r._cert && ["danger", "warn", "update"].includes(r._st.level)); }
  function forAudit(a) {
    return schemesOf(a).map(sc => (allCerts || []).find(c => c.Scheme === sc && (prjOf(a.ProjectID) ? prjOf(c.ProjectID) === prjOf(a.ProjectID) : normTitle(c.Title) === normTitle(a.Title)))).filter(Boolean);
  }
  // Odznaki z design systemu (.lfa-badge): pilne = bordo, do zaplanowania = mosiądz, w porządku = granat z ✓, brak danych = neutralna
  const BADGE = { ok: 'data-status="done"', warn: 'data-settle="sent"', danger: 'data-status="change"', update: 'data-status="planned"', none: "" };
  const LEVEL_LABEL = { ok: "W porządku", warn: "Do zaplanowania", danger: "Pilne", update: "Wpisz nowy certyfikat", none: "Brak danych" };

  // ── Kolumna „Cert. ważny do” w tabeli audytów (zamiast osobnej zakładki, Michał 2026-11-09) ──
  // Najwcześniejsza data ważności certyfikatów systemów tego audytu (do sortowania)
  function certToOf(a) { const ds = forAudit(a).map(c => d10(c.ValidTo)).filter(Boolean).sort(); return ds[0] || ""; }
  function cellHtml(a) {
    const sc = schemesOf(a); if (!sc.length) return "—";
    const cs = forAudit(a);
    if (!cs.length) return '<span class="cert-add" title="Brak danych o certyfikacie. Kliknij, aby uzupełnić.">＋ dodaj</span>';
    return cs.map(c => { const st = statusOf(c), vt = d10(c.ValidTo);
      return `<span class="cert-cell" title="${escHtml(schemeInfo(c.Scheme).label + ": " + st.text)}">${vt ? formatDate(vt) : "—"}${cs.length > 1 ? " <small>" + escHtml(schemeInfo(c.Scheme).label) + "</small>" : ""}` +
        (["danger", "warn", "update"].includes(st.level) ? `<span class="lfa-badge" ${BADGE[st.level]}>${LEVEL_LABEL[st.level]}</span>` : "") + `</span>`; }).join("");
  }
  // Klik w komórkę: istniejący certyfikat → edycja; brak → nowy, wypełniony danymi audytu
  function openForAudit(id) {
    const a = (allAudits || []).find(x => x.Id === id); if (!a) return;
    const cs = forAudit(a);
    if (cs.length) { openForm(Object.assign({ _cert: true }, cs[0])); return; }
    const sc = schemesOf(a)[0]; if (!sc) return;
    openForm({ _cert: false, Title: a.Title, ProjectID: a.ProjectID ? String(a.ProjectID) : "", Scheme: sc, CertBody: certBodyOf(a) });
  }
  const refresh = () => { if (typeof window.renderTable === "function") window.renderTable(); };
  async function checkInRegistry(r) {
    const info = schemeInfo(r.Scheme), val = r.CertNo || prjOf(r.ProjectID) || r.Title || "";
    try { await navigator.clipboard.writeText(val); showToast("Skopiowano „" + val + "”. Wklej w wyszukiwarkę " + info.label + ".", "success"); } catch { showToast("Szukaj: " + val, "info"); }
    if (info.url) window.open(info.url, "_blank", "noopener");
  }
  // ── Formularz certyfikatu (okno formularza: klik w tło nie zamyka, Esc/✕ pytają o niezapisane zmiany) ──
  const F_IDS = ["cf-title", "cf-prj", "cf-scheme", "cf-body", "cf-no", "cf-from", "cf-to", "cf-status", "cf-checked", "cf-notes"];
  function openForm(r) {
    if (!inited) { setup(); inited = true; }
    editing = r && r._cert ? r : null;
    const v = (id, x) => { $(id).value = x == null ? "" : x; };
    v("cf-title", r ? r.Title : ""); v("cf-prj", r ? r.ProjectID : ""); v("cf-scheme", r ? r.Scheme : "KZR INiG"); v("cf-body", r && r.CertBody ? r.CertBody : "CUC");
    v("cf-no", r ? r.CertNo : ""); v("cf-from", r ? d10(r.ValidFrom) : ""); v("cf-to", r ? d10(r.ValidTo) : ""); v("cf-status", r && r.RegistryStatus ? r.RegistryStatus : "ważny");
    v("cf-checked", r && r.CheckedOn ? d10(r.CheckedOn) : todayK()); v("cf-notes", r ? r.CertNotes : "");
    $("cf-heading").textContent = editing ? "Certyfikat: " + (r.Title || "") : "Nowy certyfikat";
    $("cf-delete").classList.toggle("hidden", !editing);
    show("cert-form-overlay"); formSnap = formSnapshot("cert-form-overlay");
  }
  function requestCloseForm() { if (formSnap !== null && formSnapshot("cert-form-overlay") !== formSnap && !confirm(UNSAVED_Q)) return; closeForm(); }
  function closeForm() { formSnap = null; editing = null; hide("cert-form-overlay"); }
  async function saveForm() {
    const g = id => ($(id).value || "").trim();
    if (!g("cf-title")) { showToast("Podaj nazwę klienta", "error"); return; }
    if (!g("cf-to")) { showToast("Podaj datę „Ważny do”", "error"); return; }
    const fields = { Title: g("cf-title"), ProjectID: g("cf-prj") || null, Scheme: g("cf-scheme"), CertBody: g("cf-body") || null, CertNo: g("cf-no") || null,
      ValidFrom: g("cf-from") ? safeDate(g("cf-from")) : null, ValidTo: safeDate(g("cf-to")), RegistryStatus: g("cf-status") || null,
      CheckedOn: g("cf-checked") ? safeDate(g("cf-checked")) : null, Source: editing && editing.Source === "Plan CU" && g("cf-to") === d10(editing.ValidTo) ? "Plan CU" : "Baza / ręcznie", CertNotes: g("cf-notes") || null };
    const btn = $("cf-save"); btn.disabled = true;
    try {
      await ensureReady();
      if (editing) { await updateCertificate(editing.Id, fields); Object.assign(allCerts.find(c => c.Id === editing.Id), fields); }
      else { const res = await addCertificate(fields); allCerts.push(Object.assign({ Id: res.Id || res.ID }, fields)); }
      showToast("Zapisano certyfikat: " + fields.Title, "success"); closeForm(); refresh();
    } catch (e) { showToast("Nie udało się zapisać: " + String(e.message || e).substring(0, 100), "error"); }
    finally { btn.disabled = false; }
  }
  async function removeCert() {
    if (!editing || !confirm("Usunąć wpis certyfikatu „" + (editing.Title || "") + " · " + editing.Scheme + "”? Trafi do kosza SharePoint.")) return;
    try { await deleteCertificate(editing.Id); allCerts = allCerts.filter(c => c.Id !== editing.Id); showToast("Usunięto wpis certyfikatu", "success"); closeForm(); refresh(); }
    catch (e) { showToast("Nie udało się usunąć: " + String(e.message || e).substring(0, 100), "error"); }
  }
  let ready = false;
  async function ensureReady() { if (ready || !window.certsMissing) { ready = true; return; } await ensureCertificatesList(); window.certsMissing = false; ready = true; }
  async function load() {
    try { allCerts = await fetchCertificates(); window.certsMissing = false; }
    catch { allCerts = []; window.certsMissing = true; }   // lista jeszcze nie istnieje → tworzona przy pierwszym zapisie
  }
  // Import planu CU: data ważności z kolumny „Certificate ValidTillOrPerDate”. Nowy wpis albo uzupełnienie, gdy w liście jest starsza data z planu CU.
  // Wpisów sprawdzonych w bazie lub ręcznych nie nadpisuje.
  async function upsertFromPlan(recs, source) {
    const best = new Map();
    // tylko moi klienci (AuditorName)
    recs.forEach(r => { const vt = d10(r.CertValidTo); if (!vt || r.AuditorName !== MY_AUDITOR) return; schemesOf(r).forEach(sc => { const k = keyOf(r.ProjectID, r.Title, sc); const b = best.get(k); if (!b || vt > b.vt) best.set(k, { r, sc, vt }); }); });
    if (!best.size) return { added: 0, updated: 0 };
    await ensureReady();
    let added = 0, updated = 0;
    for (const [k, { r, sc, vt }] of best) {
      const ex = allCerts.find(c => keyOf(c.ProjectID, c.Title, c.Scheme) === k);
      if (ex) {
        if (String(ex.Source || "").startsWith("Plan CU") && vt > d10(ex.ValidTo)) { const f = { ValidTo: safeDate(vt), Source: source || "Plan CU" }; await updateCertificate(ex.Id, f); Object.assign(ex, f); updated++; }
        continue;
      }
      const f = { Title: r.Title, ProjectID: r.ProjectID ? String(r.ProjectID) : null, Scheme: sc, CertBody: certBodyOf(r), ValidTo: safeDate(vt), Source: source || "Plan CU" };
      const res = await addCertificate(f); allCerts.push(Object.assign({ Id: res.Id || res.ID }, f)); added++;
    }
    return { added, updated };
  }
  function setup() {
    $("cf-close").onclick = requestCloseForm; $("cf-cancel").onclick = requestCloseForm;
    $("cf-save").onclick = saveForm; $("cf-delete").onclick = removeCert;
    $("cf-check").onclick = () => checkInRegistry({ Scheme: $("cf-scheme").value, CertNo: $("cf-no").value, ProjectID: $("cf-prj").value, Title: $("cf-title").value });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("cert-form-overlay").classList.contains("hidden")) requestCloseForm(); });
  }
  return { load, upsertFromPlan, attention, forAudit, statusOf, schemeInfo, cellHtml, certToOf, openForAudit, BUFFER, LEVEL_LABEL };
})();
window.CertModule = CertModule;

// ============================================================
// MODUŁ: PULPIT — ekran startowy (dziś · 14 dni · do zrobienia · rok w liczbach). Tylko odczyt, każda liczba to link.
// ============================================================
const DashboardModule = (function () {
  const $ = id => document.getElementById(id);
  const DNI = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "So"], DNI_FULL = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
  const MIES_D = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
  const key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mine = () => (allAudits || []).filter(a => a.AuditorName === MY_AUDITOR);
  const startOf = a => String(a.AuditDateStart || "").substring(0, 10);
  const spanDays = a => Math.max(1, Math.ceil(settleNum(a.AuditDays) || 1));
  function onDay(a, k) { const s0 = startOf(a); if (!s0) return false; if (s0 === k) return true; const e = addDays(new Date(s0 + "T12:00:00"), spanDays(a) - 1); return s0 < k && k <= key(e); }
  const custodyOf = k => { try { const i = OpiekaModule.dayInfo(new Date(k + "T12:00:00")); return i.father ? (i.reason || "opieka") : null; } catch { return null; } };
  const outlookOf = k => { try { return (SideCalModule.dayExtras(k) || {}).outlook || []; } catch { return []; } };
  const isOff = d => d.getDay() === 0 || d.getDay() === 6;

  // Przejście do Audytów z ustawionymi filtrami (czyści poprzednie)
  function goAudits(preset) {
    try { localStorage.removeItem(FILTERS_KEY); } catch {}
    const search = $("search"); if (search) search.value = preset.search || "";
    MULTI_KEYS.forEach(k => { document.querySelectorAll(`#filter-${k}-panel input[type=checkbox]`).forEach(cb => { cb.checked = !!(preset[k] && preset[k].includes(cb.value)); }); updateMultiBtn(k); });
    saveFilters();
    const b = document.querySelector('.nav-btn[data-view="myaudits"]'); if (b) b.click();
  }
  function goFinance() { const b = document.querySelector('.nav-btn[data-view="finanse"]'); if (b) b.click(); }

  function renderToday(today, tk) {
    const box = $("dash-today"); if (!box) return;
    const audits = mine().filter(a => onDay(a, tk) && a.AuditStatus !== "REJECTED");
    const custody = custodyOf(tk), outlook = outlookOf(tk);
    let main, sub;
    if (audits.length) { const a = audits[0]; main = (isMeeting(a) ? a.AuditType + ": " : "Audyt: ") + (a.Title || "—"); sub = [bodyLabel(a), a.Program, a.City, spanDays(a) > 1 ? spanDays(a) + " dni" : null].filter(Boolean).join(" · ") + (audits.length > 1 ? ` · +${audits.length - 1} więcej` : ""); }
    else { main = isOff(today) ? "Weekend" : "Dzień bez audytu"; sub = isOff(today) ? "" : "wolny termin — można planować"; }
    box.innerHTML = `<div class="d-date">${DNI_FULL[today.getDay()]} · ${today.getDate()} ${MIES_D[today.getMonth()]} ${today.getFullYear()}</div>
      <div class="d-main">${escHtml(main)}</div>${sub ? `<div class="d-sub">${escHtml(sub)}</div>` : ""}
      <div class="d-row"><span>👨‍👦</span><span>${custody ? "<b>Szymon u Ciebie</b> · " + escHtml(custody) : "Szymon u mamy"}</span></div>
      <div class="d-row"><span>📆</span><span>${outlook.length ? outlook.slice(0, 4).map(o => `<span class="d-chip">${escHtml((o.time ? o.time + " " : "") + o.subject)}</span>`).join("") + (outlook.length > 4 ? `<span class="d-chip">+${outlook.length - 4}</span>` : "") : "Outlook: brak wydarzeń" + (outlook.length === 0 && !window.__outlookLoaded ? "" : "")}</span></div>`;
    if (audits.length) { box.style.cursor = "pointer"; box.onclick = () => openModal(audits[0].Id); } else { box.style.cursor = ""; box.onclick = null; }
  }
  function renderTimeline(today) {
    const box = $("dash-timeline"); if (!box) return;
    const rows = [];
    for (let i = 0; i < 14; i++) {
      const d = addDays(today, i), k = key(d);
      const audits = mine().filter(a => onDay(a, k) && a.AuditStatus !== "REJECTED");
      const custody = custodyOf(k), outlook = outlookOf(k);
      const conflict = custody && audits.some(a => !isMeeting(a));
      const items = audits.map(a => `<span class="ac-chip ${bodyCls(a)}${startOf(a) !== k ? " cont" : ""}" data-id="${a.Id}" title="${escHtml(a.Program || "")}">${startOf(a) !== k ? "↳ " : ""}${escHtml(a.Title || "Audyt")}${isMeeting(a) ? " · " + escHtml(a.AuditType) : ""}</span>`)
        .concat(custody ? [`<span class="ac-chip ext" title="${escHtml(custody)}">👨‍👦 opieka</span>`] : [])
        .concat(outlook.slice(0, 3).map(o => `<span class="ac-chip ext">📆 ${escHtml((o.time ? o.time + " " : "") + o.subject)}</span>`))
        .concat(conflict ? ['<span class="dash-tl-conflict">⚠ kolizja z opieką</span>'] : []);
      rows.push(`<div class="dash-tl-row${i === 0 ? " today" : ""}${isOff(d) ? " weekend" : ""}"><div class="dash-tl-day"><b>${d.getDate()} ${MIES_D[d.getMonth()]}</b>${DNI[d.getDay()]}</div><div class="dash-tl-items">${items.length ? items.join("") : `<span class="dash-tl-free">${isOff(d) ? "weekend" : "wolny"}</span>`}</div></div>`);
    }
    box.innerHTML = rows.join("");
    box.querySelectorAll(".ac-chip[data-id]").forEach(c => c.onclick = () => openModal(parseInt(c.dataset.id)));
  }
  function renderTodo(today, tk) {
    const box = $("dash-todo"); if (!box) return;
    const all = mine(), in14 = key(addDays(today, 14)), in30 = key(addDays(today, 30)), in60 = key(addDays(today, 60));
    const cuDate = a => String(a.PlannedCUDate || "").substring(0, 10);
    const cards = [];
    const card = (cls, n, label, sub, list, preset, fmt) => { if (!n) return; cards.push({ cls, n, label, sub, list: list.slice(0, 4).map(fmt), more: Math.max(0, list.length - 4), preset }); };
    // 1) do zaplanowania: PLANNED z terminem CU w 30 dni, bez daty LF
    const toPlan = all.filter(a => a.AuditStatus === "PLANNED" && !a.AuditDateStart && cuDate(a) && cuDate(a) <= in30).sort((x, y) => cuDate(x).localeCompare(cuDate(y)));
    card("", toPlan.length, "Do zaplanowania", "termin CU w ciągu 30 dni, brak daty LF", toPlan, { status: ["PLANNED"] }, a => `<span><small>${formatDate(a.PlannedCUDate)}</small> ${escHtml(a.Title || "")}</span>`);
    // 2) plan audytu niewysłany: SCHEDULED w 14 dni bez PlanSentDate
    const noPlan = all.filter(a => a.AuditStatus === "SCHEDULED" && !isMeeting(a) && startOf(a) >= tk && startOf(a) <= in14 && !a.PlanSentDate).sort((x, y) => startOf(x).localeCompare(startOf(y)));
    card("warn", noPlan.length, "Plan audytu niewysłany", "audyt w ciągu 14 dni", noPlan, { status: ["SCHEDULED"], plan: ["Niewysłany"] }, a => `<span><small>${formatDate(a.AuditDateStart)}</small> ${escHtml(a.Title || "")}</span>`);
    // 3) zaległe statusy (jak w Finansach)
    const late = all.filter(a => FinanceModule.catOf(a) === "late").sort((x, y) => startOf(x).localeCompare(startOf(y)));
    card("", late.length, "Zaległe statusy", "po terminie, nadal PLANNED / SCHEDULED", late, { status: ["PLANNED", "SCHEDULED", "CHANGE"] }, a => `<span><small>${formatDate(a.AuditDateStart || a.PlannedCUDate)}</small> ${escHtml(a.Title || "")}</span>`);
    // 4) do rozliczenia: DONE nierozliczone
    const toSettle = all.filter(a => a.AuditStatus === "DONE" && settleStatusOf(a) === "Nierozliczony").sort((x, y) => startOf(x).localeCompare(startOf(y)));
    const sumFee = toSettle.reduce((s2, a) => s2 + settleCalc(a).total, 0);
    card("", toSettle.length, "Do rozliczenia", fmtPLN(sumFee) + " z kosztami", toSettle, { status: ["DONE"], settle: ["Nierozliczony"] }, a => `<span><small>${formatDate(a.AuditDateStart)}</small> ${escHtml(a.Title || "")} <small>${fmtPLN(settleCalc(a).total)}</small></span>`);
    // 5) proforma do wysłania
    const noPro = all.filter(a => a.AuditStatus === "DONE" && (!a.Proforma || a.Proforma === "Brak") && !isMeeting(a)).sort((x, y) => startOf(x).localeCompare(startOf(y)));
    card("warn", noPro.length, "Proforma do wysłania", "wykonane, proforma „Brak”", noPro, { status: ["DONE"] }, a => `<span><small>${formatDate(a.AuditDateStart)}</small> ${escHtml(a.Title || "")}</span>`);
    // 6) certyfikaty wygasające w 60 dni bez zaplanowanego audytu
    // 6) certyfikaty wymagające uwagi (lista Certificates): do zaplanowania, audyt za późno, wygasłe, zawieszone
    const certAtt = CertModule.attention().sort((x, y) => String(x.ValidTo).localeCompare(String(y.ValidTo)));
    if (certAtt.length) cards.push({ cls: "info", n: certAtt.length, label: "Certyfikaty do pilnowania", sub: "termin audytu przed końcem ważności (−" + CertModule.BUFFER + " dni)",
      list: certAtt.slice(0, 4).map(c => `<span><small>${formatDate(c.ValidTo)}</small> ${escHtml(c.Title || "")} · ${escHtml(CertModule.schemeInfo(c.Scheme).label)}</span>`), more: Math.max(0, certAtt.length - 4), preset: { search: certAtt.length === 1 ? (certAtt[0].Title || "") : "" } });
    // (stara karta z pola CertValidTo w audycie zastąpiona listą Certificates powyżej)
    if (!cards.length) { box.innerHTML = '<div class="dash-empty">✓ Nic nie czeka — wszystkie statusy, plany i rozliczenia są na bieżąco.</div>'; return; }
    box.innerHTML = cards.map((c, i) => `<div class="dash-todo-card ${c.cls}" data-i="${i}"><div class="t-num">${c.n}</div><div class="t-label">${c.label}</div><div class="t-sub">${c.sub}</div><div class="t-list">${c.list.join("")}${c.more ? `<span><small>…i ${c.more} więcej</small></span>` : ""}</div></div>`).join("");
    box.querySelectorAll(".dash-todo-card").forEach(el => el.onclick = () => { const pr = cards[parseInt(el.dataset.i)].preset;
      if (pr && pr.view) { const b = document.querySelector(`.nav-btn[data-view="${pr.view}"]`); if (b) b.click(); } else goAudits(pr); });
  }
  function renderYear(today) {
    const box = $("dash-year-box"), yl = $("dash-year"); if (!box) return;
    const y = String(today.getFullYear()); if (yl) yl.textContent = y;
    const rows = mine().filter(a => { const d = a.AuditDateStart || a.PlannedCUDate; return d && String(d).substring(0, 4) === y && FinanceModule.catOf(a); });
    const by = {}; FinanceModule.CATS.forEach(c => by[c] = FinanceModule.agg(rows.filter(a => FinanceModule.catOf(a) === c)));
    const all = FinanceModule.agg(rows); const sum = all.fee || 1;
    const kpi = (c, label) => `<div class="fin-kpi ${c}"><span class="k-label">${label}</span><span class="k-val">${fmtPLN(by[c].fee)}</span><span class="k-sub">${by[c].n} poz. · ${by[c].days} dni</span></div>`;
    const bodies = BODY_KEYS.map(k => { const its = rows.filter(a => bodyKey(a) === k && feeEligible(a)); if (!its.length) return ""; const done = its.filter(a => a.AuditStatus === "DONE" || ["Rozliczony", "Wysłany do CU"].includes(settleStatusOf(a))); return `<span>${BODY_INFO[k].label}: <b>${done.reduce((s2, a) => s2 + settleNum(a.AuditDays), 0)}</b> / ${its.reduce((s2, a) => s2 + settleNum(a.AuditDays), 0)} dni</span>`; }).join("");
    box.innerHTML = kpi("done", "Rozliczone") + kpi("sent", "Wysłane") + kpi("open", "Do rozliczenia") + kpi("plan", "Prognoza") + (by.late.n ? kpi("late", "Zaległe") : "") +
      `<div class="dash-bar"><div class="b-head"><span>Wynagrodzenie ${y}: wykonane vs plan</span><b>${fmtPLN(all.fee)}</b></div>
       <div class="b-track">${FinanceModule.CATS.map(c => `<i class="fin-sw ${c}" style="width:${(by[c].fee / sum * 100).toFixed(1)}%;border-radius:0"></i>`).join("")}</div>
       <div class="b-legend">${FinanceModule.CATS.filter(c => by[c].fee).map(c => `<span><i class="fin-sw ${c}"></i> ${FinanceModule.CAT_LABEL[c]} ${fmtPLN(by[c].fee)}</span>`).join("")}</div>
       <div class="dash-bodies">Dni audytowe wykonane / wszystkie: ${bodies || "—"}</div></div>`;
    box.querySelectorAll(".fin-kpi, .dash-bar").forEach(el => { el.style.cursor = "pointer"; el.onclick = goFinance; });
  }
  function render() { const today = new Date(); const tk = key(today); renderToday(today, tk); renderTimeline(today); renderTodo(today, tk); renderYear(today); }
  function setup() { const b = $("dash-to-fin"); if (b) b.onclick = goFinance; }
  return { setup, render };
})();
window.DashboardModule = DashboardModule;

// ============================================================
// ŚRODOWISKO TESTOWE — pasek + konfiguracja list *_TEST (tylko gdy IS_TEST; produkcja wyłącznie do odczytu)
// ============================================================
const TestEnvModule = (function () {
  const $ = id => document.getElementById(id);
  async function run(copy) {
    if (copy && !confirm("Nadpisać dane w Audits_TEST kopią produkcji?\n\nRekordy testowe zostaną usunięte i zastąpione aktualnymi danymi z listy Audits. Produkcja nie jest modyfikowana.")) return;
    const log = $("test-log"); const btns = [$("test-setup"), $("test-copy")]; btns.forEach(b => b.disabled = true);
    try {
      const r1 = await setupTestList("Audits", "Audits_TEST", copy, m => { log.textContent = m; });
      const r2 = await setupTestList("DevRequests", "DevRequests_TEST", false, m => { log.textContent = m; }).catch(e => ({ errors: ["DevRequests: " + e.message] }));
      const errs = (r1.errors || []).concat(r2.errors || []);
      log.textContent = `Gotowe: kolumny +${r1.created}` + (copy ? `, rekordy ${r1.copied}` : "") + (errs.length ? ` · błędy: ${errs.length} (konsola)` : "");
      if (errs.length) console.warn("[TEST]", errs);
      showToast(copy ? "Dane testowe odświeżone z produkcji — przeładowuję" : "Listy TEST gotowe — przeładowuję", "success");
      allAudits = await fetchAllAudits(); renderTable(); try { DashboardModule.render(); } catch {}
    } catch (e) { log.textContent = "Błąd: " + (e.message || e); showToast("Konfiguracja TEST: " + (e.message || e), "error"); }
    finally { btns.forEach(b => b.disabled = false); }
  }
  function init() {
    if (!window.IS_TEST) return;
    document.title = "[TEST] " + document.title;
    const b = $("test-banner"); if (b) b.classList.remove("hidden");
    const s1 = $("test-setup"); if (s1) s1.onclick = () => run(false);
    const s2 = $("test-copy"); if (s2) s2.onclick = () => run(true);
  }
  return { init };
})();
window.TestEnvModule = TestEnvModule;

// ============================================================
// MODUŁ: KLIENCI — karta klienta (LFA Hub, etap 1). Lista Clients + ClientId w audytach.
// Klient = rekord z danymi stałymi; audyty z obu jednostek (CU, SGS, LF) w jednej liście, certyfikaty i terminy wyliczane z audytów.
// Dopasowanie audytu: ClientId (trwałe) albo, gdy brak, znormalizowana nazwa (nazwa lub „inne zapisy”).
// ============================================================
const ClientsModule = (function () {
  const $ = id => document.getElementById(id);
  let clients = [], sel = null, q = "", proposal = null, loaded = false;
  const DAY = 864e5;

  // Klucz porównawczy nazwy: bez wielkości liter, polskich znaków, interpunkcji i form prawnych
  function norm(s) {
    let t = " " + String(s || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";
    const forms = [" sp z o o ", " sp z oo ", " spolka z ograniczona odpowiedzialnoscia ", " spolka akcyjna ", " spolka komandytowa ", " spolka jawna ",
                   " sp k ", " sp j ", " s a ", " sa ", " gmbh ", " ltd ", " bv ", " sp zoo "];
    let prev; do { prev = t; forms.forEach(f => { t = t.split(f).join(" "); }); } while (t !== prev);
    return t.replace(/\s+/g, " ").trim();
  }
  function keysOf(c) {
    const ks = new Set([norm(c.Title)]);
    String(c.Aliases || "").split(/[\n;]+/).forEach(x => { const k = norm(x); if (k) ks.add(k); });
    ks.delete(""); return ks;
  }
  function keyIndex() { const m = new Map(); clients.forEach(c => keysOf(c).forEach(k => { if (!m.has(k)) m.set(k, c.Id); })); return m; }
  function clientIdOf(a, idx) {
    if (a.ClientId != null && clients.some(c => c.Id === a.ClientId)) return a.ClientId;
    const k = norm(a.Title); return k && idx.has(k) ? idx.get(k) : null;
  }
  function groupAudits() {
    const idx = keyIndex(), by = new Map();
    (allAudits || []).forEach(a => { const id = clientIdOf(a, idx); if (id == null) return; if (!by.has(id)) by.set(id, []); by.get(id).push(a); });
    return by;
  }
  const dKey = a => String(a.AuditDateStart || "").slice(0, 10);
  const todayKey = () => new Date().toISOString().slice(0, 10);
  const BODY_SHORT = { CUC: "CU", SGS: "SGS", LF: "LF" };

  // ── ładowanie ──
  async function load() {
    if (!window.CLIENTS_ENABLED) return;
    clients = await fetchClients();
    const map = await fetchAuditClientIds();
    (allAudits || []).forEach(a => { if (map[a.Id] != null) a.ClientId = map[a.Id]; });
    loaded = true;
    if (!$("view-klienci").classList.contains("hidden")) render();
    try { DashboardModule.render(); } catch {}
  }

  // ── lista ──
  function renderList(by) {
    const box = $("cl-list"); if (!box) return;
    const nq = norm(q), raw = q.trim().toLowerCase();
    let rows = clients.filter(c => !raw || norm(c.Title).includes(nq) || (c.City || "").toLowerCase().includes(raw) || (c.NIP || "").includes(raw) ||
      Array.from(keysOf(c)).some(k => k.includes(nq)));
    rows.sort((a, b) => String(a.Title || "").localeCompare(String(b.Title || ""), "pl"));
    $("cl-count").textContent = rows.length + (rows.length === clients.length ? "" : " / " + clients.length);
    box.innerHTML = rows.map(c => {
      const au = by.get(c.Id) || [];
      const bodies = Array.from(new Set(au.map(a => BODY_SHORT[bodyKey(a)]))).join(" · ");
      const exp = certRows(au).some(r => r.left != null && r.left < 90);
      return `<button class="cl-item${c.Id === sel ? " active" : ""}" data-id="${c.Id}">
        <span class="cl-name">${escHtml(c.Title || "—")}${exp ? ' <i class="cl-warn" title="Certyfikat wygasa w ciągu 90 dni">!</i>' : ""}</span>
        <span class="cl-sub">${escHtml(c.City || "")}${c.City && au.length ? " · " : ""}${au.length ? au.length + " audyt" + (au.length === 1 ? "" : au.length < 5 ? "y" : "ów") : "bez audytów"}${bodies ? " · " + bodies : ""}</span></button>`;
    }).join("") || '<div class="cl-empty">Brak klientów. Użyj „Wyodrębnij klientów z audytów”.</div>';
    box.querySelectorAll(".cl-item").forEach(b => b.onclick = () => { sel = parseInt(b.dataset.id); proposal = null; render(); });
  }

  // certyfikaty z audytów klienta: dla każdego programu najpóźniejszy CertValidTo
  function certRows(au) {
    const m = new Map();
    au.forEach(a => {
      if (!a.CertValidTo) return;
      const progs = programsOf ? programsOf(a) : [a.Program];
      (progs && progs.length ? progs : [a.Program || "—"]).forEach(p => {
        const cur = m.get(p), v = String(a.CertValidTo).slice(0, 10);
        if (!cur || v > cur.valid) m.set(p, { prog: p, valid: v });
      });
    });
    const t = new Date(todayKey() + "T12:00:00");
    return Array.from(m.values()).map(r => ({ ...r, left: Math.ceil((new Date(r.valid + "T12:00:00") - t) / DAY) }))
      .sort((a, b) => a.valid.localeCompare(b.valid));
  }

  // ── karta ──
  function renderCard(by) {
    const box = $("cl-card"); if (!box) return;
    const c = clients.find(x => x.Id === sel);
    if (!c) { box.innerHTML = '<div class="cl-empty">Wybierz klienta z listy.</div>'; return; }
    const au = (by.get(c.Id) || []).slice().sort((a, b) => dKey(b).localeCompare(dKey(a)));
    const t = todayKey();
    const done = au.filter(a => a.AuditStatus === "DONE");
    const next = au.filter(a => dKey(a) >= t && a.AuditStatus !== "DONE" && a.AuditStatus !== "REJECTED").sort((a, b) => dKey(a).localeCompare(dKey(b)))[0];
    const last = done[0];
    const certs = certRows(au);
    const days = au.reduce((s, a) => s + (parseFloat(a.AuditDays) || 0), 0);
    const kpi = (l, v, s) => `<div class="fin-kpi"><span class="k-label">${l}</span><span class="k-val">${v}</span><span class="k-sub">${s || "&nbsp;"}</span></div>`;
    const inp = (n, l, wide) => `<label class="cl-f${wide ? " wide" : ""}"><span>${l}</span><input id="cl-f-${n}" value="${escHtml(c[n] || "")}"></label>`;
    const area = (n, l) => `<label class="cl-f wide"><span>${l}</span><textarea id="cl-f-${n}" rows="2">${escHtml(c[n] || "")}</textarea></label>`;
    box.innerHTML = `
      <div class="cl-head"><h3>${escHtml(c.Title || "—")}</h3>
        <span class="cl-head-sub">${Array.from(new Set(au.map(a => bodyLabel(a)))).join(" · ") || "brak audytów"}</span></div>
      <div class="fin-kpis cl-kpis">
        ${kpi("Audyty", au.length, days ? (Math.round(days * 100) / 100) + " dni łącznie" : "")}
        ${kpi("Ostatni audyt", last ? formatDate(last.AuditDateStart) : "—", last ? escHtml(bodyLabel(last) + " · " + (last.Program || "")) : "")}
        ${kpi("Następny", next ? formatDate(next.AuditDateStart) : "—", next ? escHtml(bodyLabel(next) + " · " + statusLabel(next.AuditStatus)) : "brak zaplanowanego")}
        ${kpi("Najbliższy certyfikat", certs[0] ? formatDate(certs[0].valid) : "—", certs[0] ? escHtml(certs[0].prog) + (certs[0].left < 0 ? " · wygasł" : " · za " + certs[0].left + " dni") : "")}
      </div>
      <div class="cl-section"><h4>Dane klienta</h4>
        <div class="cl-form">
          ${inp("Title", "Nazwa", true)}${inp("NIP", "NIP")}${inp("CertCodes", "Kody certyfikatów (FSC/PEFC)")}
          ${inp("Address", "Adres siedziby", true)}${inp("PostalCode", "Kod pocztowy")}${inp("City", "Miasto")}
          ${area("SiteAddress", "Adres zakładu / miejsca audytu (jeśli inny niż siedziba)")}
          ${inp("ContactPerson", "Osoba kontaktowa")}${inp("ClientEmail", "E-mail")}${inp("Phone", "Telefon")}
          <label class="cl-f"><span>Klient doradczy LogisticFit (bezstronność)</span><select id="cl-f-DoradczyLF" class="lfa-select"><option value="nie"${c.DoradczyLF === "tak" ? "" : " selected"}>nie</option><option value="tak"${c.DoradczyLF === "tak" ? " selected" : ""}>tak</option></select></label>
          ${area("Aliases", "Inne zapisy nazwy w audytach (po jednym w wierszu) — służą do dopasowania audytów")}
          ${area("Notes", "Notatki")}
        </div>
        <div class="cl-actions"><button id="cl-save" class="btn-action">Zapisz dane klienta</button><span id="cl-save-msg" class="fin-hint"></span></div>
      </div>
      <div class="cl-section"><h4>Certyfikaty i terminy</h4>
        ${certs.length ? `<table class="cl-table"><thead><tr><th>Program</th><th>Ważny do</th><th class="num">Pozostało</th></tr></thead><tbody>` +
          certs.map(r => `<tr><td>${escHtml(r.prog)}</td><td>${formatDate(r.valid)}</td><td class="num ${r.left < 0 ? "cl-bad" : r.left < 90 ? "cl-soon" : ""}">${r.left < 0 ? "wygasł " + (-r.left) + " dni temu" : r.left + " dni"}</td></tr>`).join("") + `</tbody></table>`
          : '<div class="cl-empty">Brak dat ważności certyfikatów w audytach tego klienta (pole „Cert valid to”).</div>'}
      </div>
      <div class="cl-section"><h4>Audyty (wszystkie jednostki)</h4>
        ${au.length ? `<table class="cl-table cl-audits"><thead><tr><th>Data</th><th>Jednostka</th><th>Program</th><th>Typ</th><th>Status</th><th>Audytor</th><th class="num">Dni</th></tr></thead><tbody>` +
          au.map(a => `<tr class="m row-body-${bodyCls(a)}" data-id="${a.Id}"><td>${formatDate(a.AuditDateStart)}</td><td>${escHtml(bodyLabel(a))}</td><td>${escHtml(a.Program || "")}</td>
            <td>${escHtml(isMeeting(a) ? kindOf(a) : shortType(a.AuditType))}</td><td>${escHtml(statusLabel(a.AuditStatus))}</td><td>${escHtml(a.AuditorName || "")}</td><td class="num">${escHtml(a.AuditDays != null ? String(a.AuditDays) : "")}</td></tr>`).join("") + `</tbody></table>`
          : '<div class="cl-empty">Brak audytów przypisanych do tego klienta.</div>'}
      </div>
      <div class="cl-section cl-docs"><h4>Dokumenty</h4>
        <div class="cl-empty">Foldery audytów z SharePoint (witryny jednostek) pojawią się tutaj po etapie migracji dokumentów.</div>
      </div>`;
    box.querySelectorAll("tr.m").forEach(tr => tr.onclick = () => openModal(parseInt(tr.dataset.id)));
    $("cl-save").onclick = save;
  }

  async function save() {
    const c = clients.find(x => x.Id === sel); if (!c) return;
    const f = {}; CLIENT_FIELDS.map(x => x.name).concat(["Title"]).forEach(n => { const el = $("cl-f-" + n); if (el) f[n] = el.value.trim(); });
    if (!f.Title) { showToast("Nazwa klienta nie może być pusta", "error"); return; }
    const btn = $("cl-save"), msg = $("cl-save-msg"); btn.disabled = true;
    try { await updateClient(c.Id, f); Object.assign(c, f); msg.textContent = "Zapisano"; showToast("Zapisano: " + f.Title, "success"); render(); }
    catch (e) { btn.disabled = false; msg.textContent = "Błąd: " + (e.message || e); showToast("Nie zapisano: " + (e.message || e), "error"); }
  }

  // ── wyodrębnianie klientów z audytów (do akceptacji) ──
  function buildProposal() {
    const idx = keyIndex(), groups = new Map();
    (allAudits || []).forEach(a => {
      const k = norm(a.Title); if (!k) return;
      if (!groups.has(k)) groups.set(k, { key: k, audits: [], names: new Map() });
      const g = groups.get(k); g.audits.push(a); g.names.set(a.Title.trim(), (g.names.get(a.Title.trim()) || 0) + 1);
    });
    const out = [];
    groups.forEach(g => {
      const names = Array.from(g.names.entries()).sort((x, y) => y[1] - x[1] || y[0].length - x[0].length).map(e => e[0]);
      const ordered = g.audits.slice().sort((a, b) => dKey(b).localeCompare(dKey(a)));
      const pick = n => { const a = ordered.find(x => x[n]); return a ? String(a[n]).trim() : ""; };
      const existingId = idx.has(g.key) ? idx.get(g.key) : null;
      const toLink = g.audits.filter(a => existingId == null ? true : a.ClientId !== existingId);
      if (existingId != null && !toLink.length) return;                      // nic do zrobienia
      const onlyMeetings = g.audits.every(a => isMeeting(a));
      out.push({ key: g.key, name: names[0], variants: names.slice(1), existingId, audits: g.audits, toLink,
        bodies: Array.from(new Set(g.audits.map(a => BODY_SHORT[bodyKey(a)]))),
        fields: { Title: names[0], Address: pick("Address"), PostalCode: pick("PostalCode"), City: pick("City"), ClientEmail: pick("ClientEmail"), Phone: pick("Phone") || pick("Mobile") },
        include: !onlyMeetings, onlyMeetings });
    });
    out.sort((a, b) => (b.existingId == null) - (a.existingId == null) || b.audits.length - a.audits.length || a.name.localeCompare(b.name, "pl"));
    return out;
  }
  function renderProposal() {
    const box = $("cl-card");
    const nNew = proposal.filter(p => p.include && p.existingId == null).length, nLink = proposal.filter(p => p.include).reduce((s, p) => s + p.toLink.length, 0);
    box.innerHTML = `<div class="cl-head"><h3>Wyodrębnianie klientów z audytów</h3><span class="cl-head-sub">Propozycja do akceptacji — nic nie zostało zapisane</span></div>
      <p class="cl-note">Audyty są grupowane po nazwie (bez wielkości liter, polskich znaków i form „sp. z o.o.”, „S.A.”). Odznacz grupy, które nie są klientami albo które trzeba połączyć ręcznie. Dane adresowe pochodzą z najnowszego audytu grupy.</p>
      <div class="cl-actions"><button id="cl-apply" class="btn-action">Utwórz ${nNew} klientów i podepnij ${nLink} audytów</button>
        <button id="cl-cancel" class="btn-ghost">Anuluj</button><span id="cl-prog" class="fin-hint"></span></div>
      <table class="cl-table cl-prop"><thead><tr><th></th><th>Klient</th><th>Miasto</th><th class="num">Audyty</th><th>Jednostki</th><th>Inne zapisy nazwy</th><th>Akcja</th></tr></thead><tbody>` +
      proposal.map((p, i) => `<tr><td><input type="checkbox" data-i="${i}" ${p.include ? "checked" : ""}></td><td><b>${escHtml(p.name)}</b>${p.onlyMeetings ? ' <small class="cl-sub">(tylko spotkania/szkolenia)</small>' : ""}</td>
        <td>${escHtml(p.fields.City)}</td><td class="num">${p.audits.length}</td><td>${p.bodies.join(" · ")}</td><td class="cl-sub">${p.variants.map(escHtml).join("; ")}</td>
        <td>${p.existingId == null ? "nowy klient" : "dopnij do istniejącego (" + p.toLink.length + ")"}</td></tr>`).join("") + `</tbody></table>`;
    box.querySelectorAll("input[type=checkbox][data-i]").forEach(cb => cb.onchange = () => { proposal[parseInt(cb.dataset.i)].include = cb.checked; renderProposal(); });
    $("cl-cancel").onclick = () => { proposal = null; render(); };
    $("cl-apply").onclick = applyProposal;
  }
  async function applyProposal() {
    const todo = proposal.filter(p => p.include); if (!todo.length) { showToast("Nic nie zaznaczono", "warn"); return; }
    const prog = $("cl-prog"), btn = $("cl-apply"); btn.disabled = true; $("cl-cancel").disabled = true;
    let made = 0, linked = 0; const errs = [];
    try {
      for (const p of todo) {
        let id = p.existingId;
        if (id == null) {
          const f = {}; Object.keys(p.fields).forEach(k => { if (p.fields[k]) f[k] = p.fields[k]; });
          if (p.variants.length) f.Aliases = p.variants.join("\n");
          const r = await addClient(f); id = r.Id; made++;
          clients.push(Object.assign({ Id: id }, f));
        } else if (p.variants.length) {                       // istniejący klient: dopisz nowe warianty nazwy
          const c = clients.find(x => x.Id === id), have = new Set(String(c.Aliases || "").split(/[\n;]+/).map(s => s.trim()).filter(Boolean));
          const add = p.variants.filter(v => !have.has(v));
          if (add.length) { const al = Array.from(have).concat(add).join("\n"); await updateClient(id, { Aliases: al }); c.Aliases = al; }
        }
        for (let i = 0; i < p.toLink.length; i += 4) {
          await Promise.all(p.toLink.slice(i, i + 4).map(async a => {
            try { await updateAudit(a.Id, { ClientId: id }); a.ClientId = id; linked++; }
            catch (e) { errs.push((a.Title || a.Id) + ": " + e.message); }
          }));
          prog.textContent = `Klienci: ${made} · podpięte audyty: ${linked}…`;
        }
      }
    } catch (e) { errs.push(e.message || String(e)); }
    proposal = null;
    showToast(`Utworzono ${made} klientów, podpięto ${linked} audytów` + (errs.length ? ` · błędy: ${errs.length}` : ""), errs.length ? "warn" : "success");
    if (errs.length) console.warn("[Klienci]", errs);
    render();
  }

  // ── konfiguracja listy ──
  async function setupSchema() {
    const b = $("cl-setup-btn"); b.disabled = true; $("cl-setup-msg").textContent = "Tworzę listę i kolumny…";
    try {
      const r = await ensureClientsSchema();
      $("cl-setup-msg").textContent = "Gotowe: " + (r.created.length ? r.created.join(", ") : "nic do dodania") + (r.errors.length ? " · błędy: " + r.errors.join("; ") : "");
      await load(); render();
    } catch (e) { b.disabled = false; $("cl-setup-msg").textContent = "Błąd: " + (e.message || e); }
  }

  function render() {
    if (!$("view-klienci")) return;
    const missing = window.clientsListMissing || window.auditClientFieldMissing;
    $("cl-setup").classList.toggle("hidden", !missing);
    const by = groupAudits();
    const unlinked = (allAudits || []).filter(a => clientIdOf(a, keyIndex()) == null).length;
    $("cl-unlinked").textContent = unlinked ? unlinked + " audytów bez klienta" : "";
    renderList(by);
    if (proposal) renderProposal(); else renderCard(by);
  }

  function setup() {
    if (!window.CLIENTS_ENABLED) return;
    const nb = $("nav-klienci"); if (nb) nb.classList.remove("hidden");
    $("cl-search").oninput = e => { q = e.target.value; render(); };
    $("cl-extract").onclick = () => { proposal = buildProposal(); sel = null; if (!proposal.length) { proposal = null; showToast("Wszystkie audyty są już przypisane do klientów", "success"); render(); return; } render(); };
    $("cl-add").onclick = async () => {
      const name = (prompt("Nazwa nowego klienta:") || "").trim(); if (!name) return;
      try { const r = await addClient({ Title: name }); clients.push({ Id: r.Id, Title: name }); sel = r.Id; proposal = null; render(); }
      catch (e) { showToast("Nie utworzono: " + (e.message || e), "error"); }
    };
    $("cl-setup-btn").onclick = setupSchema;
  }
  function clientOfAudit(a) { if (!loaded) return null; const id = clientIdOf(a, keyIndex()); return id == null ? null : clients.find(c => c.Id === id); }
  return { setup, load, render, norm, clientOfAudit };
})();
window.ClientsModule = ClientsModule;

// ============================================================
// MODUŁ: DELEGACJE — dni poza Warszawą do oświadczeń o delegacji (Michał, nagranie 2026-10-09)
// Zasady: 1 wiersz = 1 wyjazd; dni = ceil(dni audytu) + dni dojazdu; tylko On-site poza Warszawą; spotkania/szkolenia też (przełącznik).
// Zakres „Zrealizowane” = DONE / wysłane / rozliczone; zaległe (po terminie bez DONE) NIE wchodzą — osobne ostrzeżenie.
// ============================================================
const DelegModule = (function () {
  const $ = id => document.getElementById(id);
  const MIES_FULL = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
  const pad = n => String(n).padStart(2, "0");
  let scope = "done";
  const HOME = /warszaw/i;
  const isHome = a => HOME.test(String(a.City || "")) || (!a.City && HOME.test(String(a.Address || "")));
  const startOf = a => String(a.AuditDateStart || "").substring(0, 10);
  const auditDays = a => Math.max(1, Math.ceil(settleNum(a.AuditDays) || 1));
  const travelDays = a => Math.max(0, Math.round(settleNum(a.SettleTravelDays)));
  const totalDays = a => auditDays(a) + travelDays(a);
  const endOf = a => { const d = new Date(startOf(a) + "T12:00:00"); d.setDate(d.getDate() + auditDays(a) - 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const fmtD = k => k ? k.substring(8, 10) + "." + k.substring(5, 7) + "." + k.substring(0, 4) : "—";
  const range = a => auditDays(a) > 1 ? fmtD(startOf(a)).substring(0, 5) + " – " + fmtD(endOf(a)) : fmtD(startOf(a));
  const realized = a => a.AuditStatus === "DONE" || ["Rozliczony", "Wysłany do CU"].includes(settleStatusOf(a));
  const planned = a => !realized(a) && ["SCHEDULED", "PLANNED", "CHANGE"].includes(a.AuditStatus) && FinanceModule.catOf(a) !== "late";

  function period() {
    const t = $("deleg-ptype").value, v = $("deleg-pval").value || "";
    if (t === "month") { const [y, m] = v.split("-"); return { label: MIES_FULL[+m - 1] + " " + y, from: v + "-01", to: v + "-" + pad(new Date(+y, +m, 0).getDate()), nr: y + "/" + m }; }
    if (t === "quarter") { const [y, q] = v.split("-Q"); const m0 = (+q - 1) * 3 + 1; return { label: "Q" + q + " " + y, from: y + "-" + pad(m0) + "-01", to: y + "-" + pad(m0 + 2) + "-" + pad(new Date(+y, m0 + 2, 0).getDate()), nr: y + "/Q" + q }; }
    return { label: "rok " + v, from: v + "-01-01", to: v + "-12-31", nr: v };
  }
  function fillPeriodValues(keep) {
    const t = $("deleg-ptype").value, sel = $("deleg-pval"); const years = new Set([new Date().getFullYear()]);
    (allAudits || []).forEach(a => { const d = startOf(a); if (d) years.add(parseInt(d.substring(0, 4))); });
    const ys = [...years].filter(Boolean).sort((a, b) => b - a); const now = new Date(); let opts = [], def = "";
    if (t === "month") { ys.forEach(y => { for (let m = 12; m >= 1; m--) opts.push([y + "-" + pad(m), MIES_FULL[m - 1] + " " + y]); }); def = now.getFullYear() + "-" + pad(now.getMonth() + 1); }
    else if (t === "quarter") { ys.forEach(y => { for (let q = 4; q >= 1; q--) opts.push([y + "-Q" + q, "Q" + q + " " + y]); }); def = now.getFullYear() + "-Q" + (Math.floor(now.getMonth() / 3) + 1); }
    else { ys.forEach(y => opts.push([String(y), String(y)])); def = String(now.getFullYear()); }
    sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
    sel.value = (keep && opts.some(o => o[0] === keep)) ? keep : def;
  }
  function pick() {
    const P = period(), withMeet = $("deleg-meetings").checked;
    const base = (allAudits || []).filter(a => a.AuditorName === MY_AUDITOR && startOf(a) && startOf(a) >= P.from && startOf(a) <= P.to && a.AuditStatus !== "REJECTED" && (withMeet || !isMeeting(a)));
    const inScope = a => scope === "done" ? realized(a) : scope === "plan" ? planned(a) : (realized(a) || planned(a));
    const skipped = base.filter(a => inScope(a) && (a.AuditMode === "Online" || isHome(a)));
    const rows = base.filter(a => inScope(a) && a.AuditMode !== "Online" && !isHome(a)).sort((x, y) => startOf(x).localeCompare(startOf(y)));
    const late = base.filter(a => FinanceModule.catOf(a) === "late" && a.AuditMode !== "Online" && !isHome(a));
    return { P, rows, skipped, late };
  }
  function render() {
    const { P, rows, skipped, late } = pick();
    const days = rows.reduce((s2, a) => s2 + totalDays(a), 0), km = rows.reduce((s2, a) => s2 + settleNum(a.SettleKm), 0), hotels = rows.filter(a => settleNum(a.SettleHotel) > 0).length;
    $("deleg-kpis").innerHTML = [["wyjazdów", rows.length], ["dni delegacji", days], ["km łącznie", km ? km.toLocaleString("pl-PL") : "—"], ["noclegi (hotel)", hotels], ["pominięte", skipped.length]]
      .map(([l, v]) => `<div class="fin-kpi"><span class="k-label">${l}</span><span class="k-val">${v}</span></div>`).join("");
    const lateBox = $("deleg-late");
    if (scope === "done" && late.length) { lateBox.classList.remove("hidden"); lateBox.innerHTML = `<div class="fin-late-head"><b>⚠ ${late.length} ${late.length === 1 ? "wyjazd po terminie nie ma" : "wyjazdów po terminie nie ma"} statusu DONE — nie ujęte w zestawieniu</b><span>Oświadczenie o delegacji opieraj tylko na potwierdzonych audytach. Ustaw status w oknie audytu lub w banerze wyżej.</span></div>` + late.map(a => `<div class="fin-list-row late" data-id="${a.Id}"><span class="d">${fmtD(startOf(a))}</span><span class="t" style="cursor:pointer">${escHtml(a.Title || "")}<small>${escHtml(a.City || "")} · ${statusLabel(a.AuditStatus)}</small></span><span></span></div>`).join(""); lateBox.querySelectorAll(".t").forEach(el => el.onclick = () => openModal(parseInt(el.parentElement.dataset.id))); }
    else { lateBox.classList.add("hidden"); lateBox.innerHTML = ""; }
    const t = $("deleg-table");
    t.innerHTML = `<thead><tr><th>Od – do</th><th class="num">Dni</th><th class="num">+dojazd</th><th>Klient</th><th>Miejscowość</th><th>Zlec.</th><th>Rodzaj · program</th><th>Trasa</th><th class="num">Km</th><th>Nocleg</th><th>Oświadczenie</th></tr></thead><tbody>` +
      (rows.map(a => `<tr class="m" data-id="${a.Id}"><td class="num">${range(a)}</td><td class="num"><strong>${totalDays(a)}</strong></td><td class="num">${travelDays(a) ? "+" + travelDays(a) : "—"}</td><td class="wrap"><strong>${escHtml(a.Title || "—")}</strong></td><td>${escHtml(a.City || "—")}</td><td>${bodyLabel(a)}</td><td>${isMeeting(a) ? escHtml(a.AuditType) : shortType(a.AuditType || "")} · ${escHtml(a.Program || "")}</td><td class="wrap">${escHtml(a.SettleRoute || "—")}</td><td class="num">${settleNum(a.SettleKm) || "—"}</td><td>${settleNum(a.SettleHotel) > 0 ? "tak" : "—"}</td><td><button class="btn-deleg-row${a.DelegNo ? " has" : ""}" data-id="${a.Id}" title="${a.DelegNo ? "Wydrukuj ponownie " + escHtml(a.DelegNo) : "Wystaw oświadczenie o podróży służbowej"}">📄 ${a.DelegNo ? escHtml(a.DelegNo) : "wystaw"}</button></td></tr>`).join("") || `<tr><td colspan="11" class="settle-empty">Brak wyjazdów w okresie: ${escHtml(P.label)}.</td></tr>`) +
      (rows.length ? `<tr class="total"><td>Razem</td><td class="num">${days}</td><td class="num">${rows.reduce((s2, a) => s2 + travelDays(a), 0) || "—"}</td><td colspan="5">${rows.length} wyjazdów · ${BODY_KEYS.map(k => { const r = rows.filter(a => bodyKey(a) === k); return r.length ? BODY_INFO[k].short + " " + r.length + " (" + r.reduce((s2, a) => s2 + totalDays(a), 0) + " dni)" : ""; }).filter(Boolean).join(" · ")}</td><td class="num">${km ? km.toLocaleString("pl-PL") : "—"}</td><td>${hotels || "—"}</td><td></td></tr>` : "") + "</tbody>";
    t.querySelectorAll("tr.m").forEach(tr => tr.onclick = () => openModal(parseInt(tr.dataset.id)));
    t.querySelectorAll(".btn-deleg-row").forEach(b => b.onclick = e => { e.stopPropagation(); const a = (allAudits || []).find(x => x.Id === parseInt(b.dataset.id)); if (a) openStatement(a); });
    $("deleg-skipped").textContent = skipped.length ? "Pominięte (nie są delegacją): " + skipped.map(a => (a.Title || "") + " · " + fmtD(startOf(a)) + " · " + (a.AuditMode === "Online" ? "Online" : a.City || "Warszawa")).join("; ") : "";
  }

  // ── PDF: zestawienie do druku (A4 poziomo), bez kwot ──
  async function exportPdf() {
    const { P, rows, skipped } = pick();
    if (!rows.length) { showToast("Brak wyjazdów w wybranym okresie", "warn"); return; }
    const btn = $("deleg-pdf"); btn.disabled = true; const old = btn.textContent; btn.textContent = "Generuję PDF…";
    try {
      await loadPdfFonts();
      const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" }); registerPdfFonts(doc);
      const F = pdfFontRegular ? "Archivo" : "helvetica"; const T = t => LfaTheme.triplet(t, "light");
      const GRANAT = T("--lfa-granat"), BORDO = T("--lfa-bordo"), MOS = T("--lfa-mosiadz-text"), INK = T("--lfa-atrament"), MUTED = T("--lfa-szary"), PAPIER = T("--lfa-papier"), LINE = T("--lfa-border"), TINT = T("--lfa-info-bg"), DISK = T("--lfa-surface-2"), WHITE = T("--lfa-surface");
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), MX = 14;
      const now = new Date(), issued = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear();
      const nr = "D/" + P.nr.replace("/", "/") + "-001"; const auditor = String(MY_AUDITOR || "").split(" ").reverse().join(" ");
      const k = 14 / 535.69, x0 = MX, y0 = 11, px = v => x0 + v * k, py = v => y0 + v * k;
      doc.setLineCap("round"); doc.setDrawColor(...BORDO); doc.setLineWidth(54 * k); doc.line(px(320), py(332.6), px(449.3), py(476.2)); doc.setFillColor(...BORDO); doc.circle(px(449.3), py(476.2), 33.5 * k, "F");
      doc.setFillColor(...DISK); doc.circle(px(206), py(206), 156 * k, "F"); doc.setDrawColor(...GRANAT); doc.setLineWidth(10 * k); doc.circle(px(206), py(206), 130 * k, "S");
      doc.line(px(76), py(206), px(336), py(206)); doc.line(px(91.7), py(144), px(320.3), py(144)); doc.line(px(91.7), py(268), px(320.3), py(268)); doc.line(px(206), py(76), px(206), py(336));
      doc.ellipse(px(206), py(206), 45 * k, 130 * k, "S"); doc.ellipse(px(206), py(206), 88 * k, 130 * k, "S"); doc.setDrawColor(...BORDO); doc.setLineWidth(24 * k); doc.circle(px(206), py(206), 168 * k, "S"); doc.setLineCap("butt");
      doc.setFont(F, "bold"); doc.setFontSize(11.5); doc.setTextColor(...BORDO); doc.text("LF", MX + 16, 18.5); doc.setTextColor(...GRANAT); doc.text("ASSURANCE", MX + 16 + doc.getTextWidth("LF "), 18.5);
      doc.setFont(F, "normal"); doc.setFontSize(6.5); doc.setTextColor(...MOS); doc.text("AUDIT SYSTEM", MX + 16, 22.6, { charSpace: 0.5 });
      doc.setFont(F, "bold"); doc.setFontSize(9); doc.setTextColor(...GRANAT); doc.text("ZESTAWIENIE DELEGACJI", W - MX, 15, { align: "right" });
      doc.setFont(F, "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text("Nr " + nr, W - MX, 19.5, { align: "right" }); doc.text("Wystawiono " + issued, W - MX, 23.5, { align: "right" });
      doc.setDrawColor(...MOS); doc.setLineWidth(0.3); doc.line(MX, 28.5, W - MX, 28.5);
      doc.setFont(F, "bold"); doc.setFontSize(15); doc.setTextColor(...GRANAT); doc.text("Dni delegacji — " + P.label, MX, 38.5);
      doc.setFont(F, "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      doc.text(auditor + " · LF Assurance · " + (scope === "done" ? "zrealizowane audyty i spotkania poza Warszawą" : scope === "plan" ? "zaplanowane wyjazdy (prognoza)" : "zrealizowane i zaplanowane wyjazdy") , MX, 44);
      const days = rows.reduce((s2, a) => s2 + totalDays(a), 0), km = rows.reduce((s2, a) => s2 + settleNum(a.SettleKm), 0), hotels = rows.filter(a => settleNum(a.SettleHotel) > 0).length;
      const meta = [["Okres", fmtD(P.from) + " – " + fmtD(P.to)], ["Zakres", scope === "done" ? "Zrealizowane (DONE, wysłane, rozliczone)" : scope === "plan" ? "Zaplanowane (SCHEDULED)" : "Wszystko"], ["Wyjazdy", rows.length + " · " + days + " dni delegacji"], ["Miejsce pracy", "Warszawa (wyjazdy liczone od/do)"]];
      doc.setFillColor(...PAPIER); doc.roundedRect(MX, 48, W - 2 * MX, 12, 1.5, 1.5, "F"); const cw = (W - 2 * MX) / meta.length;
      meta.forEach((m, i) => { const x = MX + 4 + i * cw; doc.setFont(F, "normal"); doc.setFontSize(6); doc.setTextColor(...MOS); doc.text(m[0].toUpperCase(), x, 52.6, { charSpace: 0.4 }); doc.setFont(F, "bold"); doc.setFontSize(8.5); doc.setTextColor(...INK); doc.text(m[1], x, 57.2); });
      const num2 = n => String(Math.round(n * 10) / 10).replace(".", ",");
      doc.autoTable({
        startY: 64, margin: { left: MX, right: MX, bottom: 20 }, theme: "plain",
        styles: { font: F, fontSize: 7.6, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.15 }, cellPadding: { top: 2.2, right: 2.4, bottom: 2.2, left: 2.4 }, overflow: "linebreak", valign: "top" },
        headStyles: { font: F, fontStyle: "bold", fontSize: 6.6, fillColor: WHITE, textColor: GRANAT, lineWidth: 0 }, footStyles: { font: F, fontStyle: "bold", fontSize: 7.6, fillColor: TINT, textColor: GRANAT, lineWidth: 0 }, showFoot: "lastPage",
        didDrawCell: d => { if (d.section === "head") { doc.setDrawColor(...BORDO); doc.setLineWidth(0.5); doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height); } },
        head: [["Lp", "Od – do", "Dni", "MD", "Klient", "Miejscowość", "Zlec.", "Rodzaj · program", "Trasa", "Km", "Nocleg", "Nr PRJ"]],
        body: rows.map((a, i) => [String(i + 1), range(a), String(totalDays(a)) + (travelDays(a) ? " (+" + travelDays(a) + ")" : ""), isMeeting(a) ? "—" : num2(settleNum(a.AuditDays) || 1), a.Title || "—", a.City || "—", BODY_INFO[bodyKey(a)].short, (isMeeting(a) ? a.AuditType : shortType(a.AuditType || "")) + " · " + (a.Program || ""), a.SettleRoute || "—", settleNum(a.SettleKm) ? num2(settleNum(a.SettleKm)) : "—", settleNum(a.SettleHotel) > 0 ? "tak" : "—", a.ProjectID ? String(a.ProjectID) : "—"]),
        foot: [[{ content: "Razem", colSpan: 2 }, String(days), "", { content: rows.length + " wyjazdów · " + BODY_KEYS.map(bk => { const r = rows.filter(a => bodyKey(a) === bk); return r.length ? BODY_INFO[bk].short + " " + r.length + " (" + r.reduce((s2, a) => s2 + totalDays(a), 0) + " dni)" : ""; }).filter(Boolean).join(" · "), colSpan: 5 }, km ? num2(km) : "—", String(hotels || "—"), ""]],
        columnStyles: { 0: { cellWidth: 8, halign: "right" }, 1: { cellWidth: 30 }, 2: { cellWidth: 14, halign: "right", fontStyle: "bold" }, 3: { cellWidth: 10, halign: "right" }, 4: { cellWidth: 52, fontStyle: "bold", textColor: GRANAT }, 5: { cellWidth: 28 }, 6: { cellWidth: 11 }, 7: { cellWidth: 36 }, 8: { cellWidth: "auto", textColor: MUTED }, 9: { cellWidth: 14, halign: "right" }, 10: { cellWidth: 13 }, 11: { cellWidth: 18 } },
        didParseCell: d => { if (d.section !== "body" && [2, 3, 9].includes(d.column.index) && !(d.cell.colSpan > 1)) d.cell.styles.halign = "right"; },
      });
      let y = doc.lastAutoTable.finalY + 8; if (y + 40 > H - 18) { doc.addPage(); y = 20; }
      const bw = 92, bx = W - MX - bw, rh = 7; let yl = y;
      const line = (label, val, strong) => { if (strong) { doc.setFillColor(...GRANAT); doc.rect(bx, yl, bw, rh + 2, "F"); doc.setTextColor(...PAPIER); doc.setFont(F, "bold"); doc.setFontSize(9.5); doc.text(label, bx + 4, yl + 5.9); doc.text(val, bx + bw - 4, yl + 5.9, { align: "right" }); yl += rh + 2; }
        else { doc.setTextColor(...INK); doc.setFont(F, "normal"); doc.setFontSize(8.2); doc.text(label, bx + 4, yl + 4.8); doc.text(val, bx + bw - 4, yl + 4.8, { align: "right" }); doc.setDrawColor(...LINE); doc.setLineWidth(0.15); doc.line(bx, yl + rh, bx + bw, yl + rh); yl += rh; } };
      BODY_KEYS.forEach(bk => { const r = rows.filter(a => bodyKey(a) === bk); if (r.length) line("Dni delegacji — " + BODY_INFO[bk].full, String(r.reduce((s2, a) => s2 + totalDays(a), 0)), false); });
      line("Razem dni delegacji", String(days), true); doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.rect(bx, y, bw, yl - y, "S");
      doc.setFont(F, "normal"); doc.setFontSize(7.2); doc.setTextColor(...MUTED);
      const notes = ["Zasada liczenia: dni delegacji = dni trwania audytu u klienta (data audytu LF + liczba dni, zaokrąglone w górę) + dni dojazdu wpisane w audycie. Źródło: LFA CRM System, lista Audits."]
        .concat(skipped.length ? ["Pominięte (nie są delegacją): " + skipped.map(a => (a.Title || "") + ", " + fmtD(startOf(a)) + ", " + (a.AuditMode === "Online" ? "Online" : a.City || "Warszawa")).join("; ") + "."] : []);
      let ny = y + 4; notes.forEach(t => { const ls = doc.splitTextToSize(t, bx - MX - 10); doc.text(ls, MX, ny); ny += ls.length * 3.4 + 1.5; });
      const sy = Math.max(yl, ny) + 20; doc.setDrawColor(...INK); doc.setLineWidth(0.2); doc.line(MX, sy, MX + 78, sy); doc.setFontSize(6.5); doc.setTextColor(...MUTED); doc.text("SPORZĄDZIŁ · " + auditor.toUpperCase(), MX, sy + 3.6);
      const pages = doc.internal.getNumberOfPages();
      for (let p2 = 1; p2 <= pages; p2++) { doc.setPage(p2); doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(MX, H - 13, W - MX, H - 13); doc.setFont(F, "normal"); doc.setFontSize(6.3); doc.setTextColor(...MUTED);
        doc.text("LF Assurance · Gocławska 9B/7, 03-810 Warszawa · NIP 9182077986 · REGON 527791960", MX, H - 9); doc.text("Wygenerowano z LFA CRM System · " + issued + " · strona " + p2 + " / " + pages, W - MX, H - 9, { align: "right" }); }
      await saveBlobFile(doc.output("blob"), "Delegacje_" + P.nr.replace("/", "-") + (scope === "done" ? "" : "_" + scope) + ".pdf");
      showToast("⬇ Zestawienie delegacji gotowe (" + rows.length + " wyjazdów, " + days + " dni)", "success");
    } catch (e) { console.error(e); showToast("Nie udało się wygenerować PDF: " + String(e.message || e).substring(0, 90), "error"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  // ══════════ OŚWIADCZENIE O PODRÓŻY SŁUŻBOWEJ (wzór inFakt → LF Assurance) ══════════
  // Decyzje Michała 2026-10-09: godziny domyślne 06:00/20:00 (dojazd dzień wcześniej 16:00), jeden dokument na wyjazd
  // (lista miast), także spotkania/szkolenia, podpis zawsze, zbiorczy PDF za okres.
  const eligible = a => !!(a && startOf(a) && a.AuditMode !== "Online" && !isHome(a) && a.AuditStatus !== "REJECTED");
  const addD = (k, n) => { const d = new Date(k + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  function defaults(a) {
    const tv = travelDays(a), dep = tv > 0 ? [addD(startOf(a), -1), "16:00"] : [startOf(a), "06:00"];
    const ret = [endOf(a), "20:00"];
    const dest = a.City || "";
    const purpose = (isMeeting(a) ? a.AuditType : "Audyt " + (a.Program || "") + (a.AuditType ? " (" + shortType(a.AuditType) + ")" : "")) + " — " + (a.Title || "") + (a.ProjectID ? ", PRJ " + a.ProjectID : "") + ", na zlecenie " + BODY_INFO[bodyKey(a)].full;
    const parse = v => { const m = String(v || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/); return m ? [m[1], m[2]] : null; };
    return { depart: parse(a.DelegDepart) || dep, ret: parse(a.DelegReturn) || ret, place: "Warszawa", dest, purpose, transport: settleNum(a.SettleKm) > 0 || !a.SettleTickets ? "samochód osobowy" : "pociąg" };
  }
  function nextNo(k) { // DEL/nnn/MM/RRRR (format księgowości, Michał 2026-10-09) — kolejny numer w miesiącu wyjazdu
    const suf = "/" + k.substring(5, 7) + "/" + k.substring(0, 4);
    const used = (allAudits || []).map(a => String(a.DelegNo || "")).filter(n => n.startsWith("DEL/") && n.endsWith(suf)).map(n => parseInt(n.split("/")[1]) || 0);
    return "DEL/" + String(Math.max(0, ...used) + 1).padStart(3, "0") + suf;
  }
  let stmtAudit = null;
  function openStatement(a) {
    if (!eligible(a)) { showToast("Ten wpis nie jest delegacją (Online, Warszawa lub odwołany)", "warn"); return; }
    stmtAudit = a; const d = defaults(a);
    $("deleg-f-info").textContent = (a.Title || "") + " · " + range(a) + " · " + bodyLabel(a) + " · " + (a.Program || "") + (travelDays(a) ? " · dojazd +" + travelDays(a) + " dni" : "");
    $("deleg-f-depart-d").value = d.depart[0]; $("deleg-f-depart-t").value = d.depart[1]; $("deleg-f-return-d").value = d.ret[0]; $("deleg-f-return-t").value = d.ret[1];
    $("deleg-f-place").value = d.place; $("deleg-f-dest").value = d.dest; $("deleg-f-purpose").value = d.purpose; $("deleg-f-transport").value = d.transport;
    $("deleg-f-no").textContent = a.DelegNo || (nextNo(startOf(a)) + " (zostanie nadany)");
    show("deleg-overlay");
  }
  function closeStatement() { hide("deleg-overlay"); stmtAudit = null; }

  // Pieczęcie i podpis — render w przeglądarce (jsPDF nie czyta SVG): lockup bordo + tekst w Archivo na canvas
  const assets = {};
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Nie wczytano " + src)); i.src = src; });
  async function stampCompany() {
    if (assets.company) return assets.company;
    await document.fonts.load("600 46px Archivo").catch(() => {});
    const img = await loadImg("design/assets/stamps/lockup_bordo.svg");
    const c = document.createElement("canvas"); c.width = 1200; c.height = 520; const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, 1200, 520);   // lfa-allow: białe tło dokumentu (JPEG bez przezroczystości)
    const lw = 1000, lh = Math.round(lw * img.height / img.width); g.drawImage(img, (1200 - lw) / 2, 40, lw, lh);
    g.strokeStyle = "#6E1F2C"; g.lineWidth = 4; g.setLineDash([14, 10]); [285, 460].forEach(y => { g.beginPath(); g.moveTo(60, y); g.lineTo(1140, y); g.stroke(); });   // lfa-allow: kolor tuszu pieczęci
    g.fillStyle = "#6E1F2C"; g.textAlign = "center"; g.font = "600 46px Archivo, Arial"; g.fillText("ul. Gocławska 9B/7, 03-810 Warszawa", 600, 345);   // lfa-allow
    g.font = "600 44px Archivo, Arial"; g.fillText("NIP 918-207-79-86  ·  REGON 527791960", 600, 412);
    return (assets.company = c.toDataURL("image/jpeg", 0.88));
  }
  async function stampName() {
    if (assets.name) return assets.name;
    await document.fonts.load("700 92px Archivo").catch(() => {});
    const c = document.createElement("canvas"); c.width = 1200; c.height = 300; const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, 1200, 300);   // lfa-allow: białe tło
    g.fillStyle = "#6E1F2C"; g.strokeStyle = "#6E1F2C"; g.textAlign = "center";   // lfa-allow: kolor tuszu pieczęci
    g.font = "700 92px Archivo, Arial"; g.fillText("MICHAŁ RZEŹNIK", 600, 110); g.lineWidth = 5; g.beginPath(); g.moveTo(120, 160); g.lineTo(1080, 160); g.stroke();
    g.font = "600 58px Archivo, Arial"; g.fillText("LF ASSURANCE", 600, 240);
    return (assets.name = c.toDataURL("image/jpeg", 0.88));
  }
  async function signature() {
    if (assets.sig) return assets.sig;
    const img = await loadImg("design/assets/stamps/podpis_michal.png"); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);   // lfa-allow: białe tło
    return (assets.sig = c.toDataURL("image/jpeg", 0.9));
  }
  const fmtDT = (d, t) => fmtD(d) + ", " + t;

  // Jedna strona A4 pionowo na wyjazd
  async function drawStatementPage(doc, F, a, f, no, T) {
    const GRANAT = T("--lfa-granat"), BORDO = T("--lfa-bordo"), MOS = T("--lfa-mosiadz-text"), INK = T("--lfa-atrament"), MUTED = T("--lfa-szary"), LINE = T("--lfa-border"), DISK = T("--lfa-surface-2");
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), MX = 20;
    const k = 14 / 535.69, x0 = MX, y0 = 14, px = v => x0 + v * k, py = v => y0 + v * k;
    doc.setLineCap("round"); doc.setDrawColor(...BORDO); doc.setLineWidth(54 * k); doc.line(px(320), py(332.6), px(449.3), py(476.2)); doc.setFillColor(...BORDO); doc.circle(px(449.3), py(476.2), 33.5 * k, "F");
    doc.setFillColor(...DISK); doc.circle(px(206), py(206), 156 * k, "F"); doc.setDrawColor(...GRANAT); doc.setLineWidth(10 * k); doc.circle(px(206), py(206), 130 * k, "S");
    doc.line(px(76), py(206), px(336), py(206)); doc.line(px(91.7), py(144), px(320.3), py(144)); doc.line(px(91.7), py(268), px(320.3), py(268)); doc.line(px(206), py(76), px(206), py(336));
    doc.ellipse(px(206), py(206), 45 * k, 130 * k, "S"); doc.ellipse(px(206), py(206), 88 * k, 130 * k, "S"); doc.setDrawColor(...BORDO); doc.setLineWidth(24 * k); doc.circle(px(206), py(206), 168 * k, "S"); doc.setLineCap("butt");
    doc.setFont(F, "bold"); doc.setFontSize(11.5); doc.setTextColor(...BORDO); doc.text("LF", MX + 16, 21.5); doc.setTextColor(...GRANAT); doc.text("ASSURANCE", MX + 16 + doc.getTextWidth("LF "), 21.5);
    doc.setFont(F, "normal"); doc.setFontSize(6.5); doc.setTextColor(...MOS); doc.text("INDEPENDENT VERIFICATION", MX + 16, 25.6, { charSpace: 0.5 });
    doc.setFont(F, "bold"); doc.setFontSize(8.5); doc.setTextColor(...GRANAT); doc.text("OŚWIADCZENIE O PODRÓŻY SŁUŻBOWEJ", W - MX, 18, { align: "right" });
    doc.setFont(F, "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text("Nr " + no, W - MX, 22.5, { align: "right" });
    doc.text("Dotyczy: " + (a.Title || "") + (a.ProjectID ? " · PRJ " + a.ProjectID : ""), W - MX, 26.5, { align: "right" });
    doc.setDrawColor(...MOS); doc.setLineWidth(0.3); doc.line(MX, 31, W - MX, 31);
    // Dane firmy (pieczęć) + miejscowość, data
    doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text("Dane firmy", MX, 42);
    doc.addImage(await stampCompany(), "JPEG", MX, 44, 72, 31.2);
    const now = new Date(); const issued = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear();
    doc.setFontSize(10); doc.setTextColor(...INK); doc.text(f.place + ", " + issued, W - MX, 47, { align: "right" });
    doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text("(miejscowość, data)", W - MX, 51.5, { align: "right" });
    // Oświadczenie
    doc.setFont(F, "bold"); doc.setFontSize(15); doc.setTextColor(...GRANAT); doc.text("Oświadczenie", W / 2, 98, { align: "center" });
    doc.setFont(F, "normal"); doc.setFontSize(10.5); doc.setTextColor(...INK);
    const lineH = 6.2; let y = 112;
    const para = (txt) => { const ls = doc.splitTextToSize(txt, W - 2 * MX); doc.text(ls, MX, y); y += ls.length * lineH + 2; };
    para(`Oświadczam, że w dniach od ${fmtD(f.depart[0])} do ${fmtD(f.ret[0])} przebywałem w podróży służbowej krajowej.`);
    y += 2;
    const items = [`Docelowe miejsce podróży (miasto): ${f.dest || "—"}`, `Godzina i miejsce wyjazdu środkami komunikacji lądowej: ${fmtDT(f.depart[0], f.depart[1])}, ${f.place}`,
      `Godzina i miejsce powrotu środkami komunikacji lądowej: ${fmtDT(f.ret[0], f.ret[1])}, ${f.place}`, `Cel podróży: ${f.purpose}`];
    items.forEach((t, i) => { const ls = doc.splitTextToSize(t, W - 2 * MX - 10); doc.text(String(i + 1) + ".", MX + 2, y); doc.text(ls, MX + 10, y); y += ls.length * lineH + 2.5; });
    y += 4; doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    const extra = [`Środek transportu: ${f.transport}` + (a.SettleRoute ? `, trasa ${a.SettleRoute}` : "") + (settleNum(a.SettleKm) ? `, ${settleNum(a.SettleKm)} km` : "") + ".",
      `Nocleg: ${settleNum(a.SettleHotel) > 0 ? "tak" : "nie"}. Dni delegacji wg LFA CRM System: ${totalDays(a)}` + (travelDays(a) ? ` (w tym dojazd ${travelDays(a)})` : "") + "."];
    extra.forEach(t => para(t));
    // Podpis + pieczęć imienna
    const sx = W - MX - 70, sy = Math.max(y + 18, 200);
    doc.addImage(await signature(), "JPEG", sx + 6, sy, 58, 58 * 182 / 445);           // podpis
    doc.addImage(await stampName(), "JPEG", sx, sy + 24.5, 70, 70 * 300 / 1200);        // pieczęć imienna pod podpisem
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.2); doc.setLineDashPattern([0.6, 0.8], 0); doc.line(sx, sy + 43.5, sx + 70, sy + 43.5); doc.setLineDashPattern([], 0);
    doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text("(podpis i pieczęć)", sx + 35, sy + 47.5, { align: "center" });
    doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(MX, H - 16, W - MX, H - 16);
    doc.setFont(F, "normal"); doc.setFontSize(6.3); doc.setTextColor(...MUTED);
    doc.text("LF Assurance · Gocławska 9B/7, 03-810 Warszawa · NIP 9182077986 · REGON 527791960", MX, H - 11); doc.text("Wygenerowano z LFA CRM System · " + issued, W - MX, H - 11, { align: "right" });
  }
  function readForm() {
    return { depart: [$("deleg-f-depart-d").value, $("deleg-f-depart-t").value || "06:00"], ret: [$("deleg-f-return-d").value, $("deleg-f-return-t").value || "20:00"],
      place: $("deleg-f-place").value.trim() || "Warszawa", dest: $("deleg-f-dest").value.trim(), purpose: $("deleg-f-purpose").value.trim(), transport: $("deleg-f-transport").value };
  }
  async function persist(a, f, no) {
    if (window.settleRateFieldMissing) return false;   // kolumn jeszcze nie ma — PDF i tak wychodzi, numer nie zostaje
    const fields = { DelegDepart: f.depart[0] + " " + f.depart[1], DelegReturn: f.ret[0] + " " + f.ret[1], DelegNo: no };
    try { await updateAudit(a.Id, fields); Object.assign(a, fields); return true; } catch (e) { console.warn("Deleg save", e); return false; }
  }
  async function newDoc() {
    await loadPdfFonts(); const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }); registerPdfFonts(doc);
    return { doc, F: pdfFontRegular ? "Archivo" : "helvetica", T: t => LfaTheme.triplet(t, "light") };
  }
  async function exportStatement() {
    const a = stmtAudit; if (!a) return; const f = readForm();
    if (!f.depart[0] || !f.ret[0]) { showToast("Podaj daty wyjazdu i powrotu", "warn"); return; }
    const btn = $("deleg-f-pdf"); btn.disabled = true; const old = btn.textContent; btn.textContent = "Generuję…";
    try {
      const no = a.DelegNo || nextNo(startOf(a));
      const { doc, F, T } = await newDoc(); await drawStatementPage(doc, F, a, f, no, T);
      const saved = await persist(a, f, no);
      await saveBlobFile(doc.output("blob"), "Oswiadczenie_" + no.replace(/\//g, "-") + "_" + String(a.Title || "").replace(/[^\wąćęłńóśźż]+/gi, "_").substring(0, 30) + ".pdf");
      showToast("⬇ Oświadczenie " + no + (saved ? " zapisane w audycie" : " (numer niezapisany — brak kolumn, kliknij „Skonfiguruj kolumny rozliczeń”)"), saved ? "success" : "warn");
      closeStatement(); render(); if (typeof renderTable === "function") renderTable();
    } catch (e) { console.error(e); showToast("Nie udało się wygenerować oświadczenia: " + String(e.message || e).substring(0, 90), "error"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }
  // Zbiorczo: strona na każdy wyjazd z okresu, wartości domyślne (lub zapisane), numery nadawane po kolei
  async function exportBatch() {
    const { P, rows } = pick(); const list = rows.filter(eligible);
    if (!list.length) { showToast("Brak wyjazdów w okresie", "warn"); return; }
    if (!confirm(`Wygenerować ${list.length} oświadczeń za ${P.label}?\n\nWyjazdy bez zapisanych godzin dostaną domyślne (06:00 / 20:00, dojazd dzień wcześniej 16:00). Numery zostaną nadane i zapisane.`)) return;
    const btn = $("deleg-batch"); btn.disabled = true; const old = btn.textContent;
    try {
      const { doc, F, T } = await newDoc(); let first = true, saved = 0;
      for (const a of list) { if (!first) doc.addPage(); first = false; btn.textContent = `Oświadczenie ${saved + 1}/${list.length}…`;
        const f = defaults(a); const no = a.DelegNo || nextNo(startOf(a)); await drawStatementPage(doc, F, a, f, no, T); if (await persist(a, f, no)) saved++; else a.DelegNo = a.DelegNo || no; }
      await saveBlobFile(doc.output("blob"), "Oswiadczenia_" + P.nr.replace("/", "-") + ".pdf");
      showToast(`⬇ ${list.length} oświadczeń za ${P.label}` + (saved < list.length ? ` (zapisano numery: ${saved})` : ""), "success"); render();
    } catch (e) { console.error(e); showToast("Błąd generowania: " + String(e.message || e).substring(0, 90), "error"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }
  function setup() {
    const pt = $("deleg-ptype"); if (!pt) return;
    const bb = $("deleg-batch"); if (bb) bb.onclick = exportBatch;
    const fp = $("deleg-f-pdf"); if (fp) fp.onclick = exportStatement;
    const cl = $("deleg-close"); if (cl) cl.onclick = closeStatement;
    const ov = $("deleg-overlay"); if (ov) ov.onclick = e => { if (e.target === ov) closeStatement(); };
    pt.onchange = () => { fillPeriodValues(); render(); };
    $("deleg-pval").onchange = render; $("deleg-meetings").onchange = render; $("deleg-pdf").onclick = exportPdf;
    document.querySelectorAll("#deleg-scope .op-view-btn").forEach(b => b.onclick = () => { scope = b.dataset.scope; document.querySelectorAll("#deleg-scope .op-view-btn").forEach(x => x.classList.toggle("active", x === b)); render(); });
    fillPeriodValues();
  }
  function renderAll() { if ($("deleg-pval")) { fillPeriodValues($("deleg-pval").value); render(); } }
  return { setup, render: renderAll, exportPdf, openStatement, eligible };
})();
window.DelegModule = DelegModule;



