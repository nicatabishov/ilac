// İlaç Saati — istemci
const API = location.hostname === "localhost" && new URLSearchParams(location.search).has("localapi")
  ? "http://localhost:8450/api" : "https://bebeknicat.duckdns.org/ilac/api";
const LS = "ilac.v1";
const COLORS = ["#0f6b5f", "#e8664c", "#b7791f", "#6a4fb3", "#2b6cb0", "#c2417a", "#5c7a29", "#8a5a44"];
const FOOD = {
  tok: { lbl: "Tok karnına", short: "tok" },
  ac: { lbl: "Aç karnına", short: "aç" },
  yemekle: { lbl: "Yemekle", short: "yemekle" },
  yatmadan: { lbl: "Yatmadan önce", short: "yatmadan" },
  farketmez: { lbl: "Fark etmez", short: "" },
};
const EVERY = [[1, "Her gün"], [2, "Gün aşırı"], [7, "Haftada bir"]];
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- durum ----------
let S = load();
function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(LS)) || {}; } catch {}
  if (!s.key) s.key = randKey();
  s.state ||= {};
  const st = s.state;
  st.meds ||= [];
  st.meals ||= { b: "08:00", l: "13:00", d: "19:00", n: "23:00" };
  st.offAc ??= 30;
  st.offTok ??= 15;
  st.remind ??= true;
  s.updated ||= 0;
  s.log ||= {}; // {date: {time: {medId: ts}}}
  s.draft ||= []; // onay bekleyen ilaçlar (sunucuya gitmez, hatırlatma yok)
  return s;
}
function randKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function persist() { localStorage.setItem(LS, JSON.stringify(S)); }
let pushTimer;
function save() {
  S.updated = Date.now();
  persist();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(syncUp, 400);
}
async function syncUp() {
  try { await api("/state", { method: "PUT", body: { state: S.state, tz: TZ } }); }
  catch { toast("İnternet yok — değişiklik telefonda kaydedildi, bağlanınca gönderilecek."); S.dirty = true; persist(); }
}
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul";

async function api(path, { method = "GET", body } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { authorization: "Bearer " + S.key, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "Hata " + r.status), { status: r.status });
  return j;
}

// ---------- tarih ----------
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const dayDiff = (a, b) => Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 86400000);
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fromMin = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function activeOn(m, date) {
  if (m.paused) return false;
  const d = dayDiff(m.start || date, date);
  if (d < 0) return false;
  if (m.days && d >= m.days) return false;
  return d % Math.max(1, m.everyN || 1) === 0;
}

// Doktor talimatı → saatler
function computeTimes(perDay, food) {
  const { b, l, d, n } = S.state.meals;
  const off = food === "ac" ? -S.state.offAc : food === "tok" ? +S.state.offTok : 0;
  // kahvaltı yoksa b = kalkış saati; tok ilaçlar öğle / akşam / gece atıştırmasına gider
  const noB = !!S.state.noB;
  const meals = noB ? [toMin(l), toMin(d), toMin(n) - 60] : [b, l, d].map(toMin);
  perDay = Math.max(1, Math.min(8, perDay | 0));
  if (food === "farketmez") {
    const start = toMin(b), end = toMin(n) - 30;
    if (perDay === 1) return [fromMin(start)];
    if (perDay === 2) return [fromMin(start), fromMin(start + 12 * 60)];
    const step = Math.max(60, (end - start) / (perDay - 1));
    return Array.from({ length: perDay }, (_, i) => fromMin(start + i * step));
  }
  if (food === "yatmadan") {
    const rest = computeTimes(perDay - 1, "tok");
    return perDay === 1 ? [fromMin(toMin(n) - 15)] : [...rest, fromMin(toMin(n) - 15)];
  }
  let picks;
  if (perDay === 1) picks = [meals[0]];
  else if (perDay === 2) picks = noB ? [meals[0], meals[1]] : [meals[0], meals[2]];
  else if (perDay === 3) picks = meals;
  else picks = [...meals, toMin(n) - 15 - off, ...Array.from({ length: perDay - 4 }, (_, i) => meals[0] + 60 * (i + 1) * 2 + 30)];
  return picks.slice(0, perDay).map((m) => fromMin(m + off)).sort();
}

function schedText(m) {
  const per = m.times.length;
  const f = FOOD[m.food]?.short;
  const every = m.everyN === 2 ? "gün aşırı" : m.everyN === 7 ? "haftada bir" : m.everyN > 1 ? `${m.everyN} günde bir` : "her gün";
  return `${every}, günde ${per} kez${f ? ", " + f : ""}`;
}
const perDose = (m) => parseFloat(String(m.dose || "1").replace(",", ".")) || 1;

function stockInfo(m) {
  if (m.stock == null || m.stock === "") return null;
  let taken = 0;
  for (const [date, slots] of Object.entries(S.log)) {
    if (date < (m.stockAt || "0")) continue;
    for (const meds of Object.values(slots)) if (meds[m.id]) taken++;
  }
  const left = Math.max(0, m.stock - taken * perDose(m));
  const perDayUse = (m.times.length * perDose(m)) / Math.max(1, m.everyN || 1);
  return { left: Math.round(left * 10) / 10, days: perDayUse ? Math.floor(left / perDayUse) : null };
}

// ---------- BUGÜN ----------
function dosesOn(date) {
  const slots = new Map();
  S.state.meds.forEach((m, i) => {
    if (!activeOn(m, date)) return;
    // eklendiği gün, eklenmeden önceki saatler sayılmaz
    const c = m.created ? new Date(m.created) : null;
    const skipBefore = c && ymd(c) === date ? c.getHours() * 60 + c.getMinutes() - 30 : -1;
    for (const t of m.times) {
      if (toMin(t) < skipBefore) continue;
      if (!slots.has(t)) slots.set(t, []);
      slots.get(t).push({ m, color: m.color || COLORS[i % COLORS.length] });
    }
  });
  return [...slots.entries()].sort(([a], [b]) => a.localeCompare(b));
}
const isTaken = (date, time, id) => !!S.log[date]?.[time]?.[id];

function renderToday() {
  const today = ymd();
  const d = new Date();
  $("#todayLabel").innerHTML = `${d.toLocaleDateString("tr-TR", { weekday: "long" })}<br>${d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}`;
  const slots = dosesOn(today);
  const nm = nowMin();
  let total = 0, done = 0, next = null;
  const html = slots.map(([t, items]) => {
    const tm = toMin(t);
    const allTaken = items.every(({ m }) => isTaken(today, t, m.id));
    const isNow = !allTaken && nm >= tm - 15 && nm <= tm + 60;
    total += items.length;
    done += items.filter(({ m }) => isTaken(today, t, m.id)).length;
    if (!allTaken && !next && nm <= tm + 60) next = { t, items };
    const rows = items.map(({ m, color }) => {
      const tk = isTaken(today, t, m.id);
      const missed = !tk && nm > tm + 60;
      const sub = [m.dose, FOOD[m.food]?.short && FOOD[m.food].lbl.toLowerCase(), missed && "kaçırıldı", tk && "içildi " + hhmm(S.log[today][t][m.id])].filter(Boolean).join(" · ");
      return `<div class="dose ${tk ? "taken" : ""} ${missed ? "missed" : ""}" style="--c:${color}">
        <div class="pill"></div>
        <div class="info"><div class="nm">${esc(m.name)}</div><div class="sub">${esc(sub)}</div></div>
        <button class="check" data-take="${t}|${m.id}" aria-label="İçtim"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>`;
    }).join("");
    const rel = tm - nm;
    const when = allTaken ? "tamam" : rel > 0 && rel < 180 ? `${rel >= 60 ? Math.floor(rel / 60) + " sa " : ""}${rel % 60} dk sonra` : "";
    const takeAll = isNow && items.length > 1 && !allTaken ? `<button class="take-all" data-takeall="${t}">Hepsini içtim</button>` : "";
    return `<div class="slot ${isNow ? "now" : ""} ${allTaken ? "done" : ""}" id="slot-${t.replace(":", "")}">
      <div class="slot-time">${t}<small>${when}</small></div>
      <div class="slot-box">${rows}${takeAll}</div></div>`;
  }).join("");
  $("#timeline").innerHTML = html;
  $("#emptyToday").hidden = S.state.meds.length > 0;
  $("#ringNum").textContent = `${done}/${total}`;
  $("#ringFg").style.strokeDashoffset = String(314.16 * (1 - (total ? done / total : 0)));
  $("#nextVal").textContent = total === 0 ? (S.state.meds.length ? "Bugün ilaç yok" : "—")
    : done === total ? "Bugünlük hepsi tamam 🎉"
    : next ? `${next.t} · ${next.items.map(({ m }) => m.name).join(", ")}` : "Kalan dozlar kaçırıldı";

  // son 7 gün
  let w = "";
  for (let i = 6; i >= 0; i--) {
    const day = addDays(today, -i);
    const sl = dosesOn(day);
    let tot = 0, ok = 0;
    for (const [t, items] of sl) for (const { m } of items) { tot++; if (isTaken(day, t, m.id)) ok++; }
    const p = tot ? ok / tot : 0;
    const cls = !tot ? "" : p === 1 ? "full" : i === 0 ? "part" : p > 0 ? "part" : "miss";
    w += `<i class="${cls} ${i === 0 ? "today" : ""}" style="--p:${Math.round(p * 100)}%">${DAYS[new Date(day + "T12:00").getDay()]}</i>`;
  }
  $("#weekStrip").innerHTML = w;
}
const hhmm = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

async function setTaken(date, time, ids, undo) {
  S.log[date] ||= {};
  S.log[date][time] ||= {};
  for (const id of ids) undo ? delete S.log[date][time][id] : (S.log[date][time][id] = Date.now());
  persist();
  renderToday();
  renderMeds();
  try { await api("/take", { method: "POST", body: { date, time, meds: ids, undo: !!undo } }); }
  catch { toast("Kaydedilemedi, internet bağlantını kontrol et."); }
}

$("#timeline").addEventListener("click", (e) => {
  const b = e.target.closest("[data-take]");
  const all = e.target.closest("[data-takeall]");
  const today = ymd();
  if (b) {
    const [t, id] = b.dataset.take.split("|");
    const undo = isTaken(today, t, id);
    setTaken(today, t, [id], undo);
    if (!undo && navigator.vibrate) navigator.vibrate(30);
  } else if (all) {
    const t = all.dataset.takeall;
    const ids = (dosesOn(today).find(([x]) => x === t)?.[1] || []).map(({ m }) => m.id);
    setTaken(today, t, ids, false);
  }
});

async function pullLog() {
  try {
    const { log } = await api("/log?from=" + addDays(ymd(), -90));
    const fresh = {};
    for (const r of log) ((fresh[r.date] ||= {})[r.time] ||= {})[r.med] = r.ts;
    S.log = fresh;
    persist();
    renderToday();
    renderMeds();
  } catch {}
}

// ---------- İLAÇLAR ----------
function renderMeds() {
  const list = S.state.meds;
  const n = S.draft.length;
  $("#draftBar").hidden = !n;
  $("#draftBar").innerHTML = n ? `<b>${n} ilaç onay bekliyor</b>${esc(S.draft.map((m) => m.name).join(", "))}<br><button class="btn primary" id="btnPlan">Planı oluştur</button>` : "";
  $("#btnPlan")?.addEventListener("click", openPlan);
  $("#btnReplan").hidden = !!n || !list.some((m) => !m.paused);
  $("#medList").innerHTML = list.length ? list.map((m, i) => {
    const st = stockInfo(m);
    const today = ymd();
    const d = m.days ? m.days - dayDiff(m.start, today) : null;
    const tags = [
      ...m.times.map((t) => `<span class="tag">${t}</span>`),
      m.paused ? `<span class="tag off">duraklatıldı</span>` : "",
      d != null ? (d > 0 ? `<span class="tag ${d <= 2 ? "warn" : "off"}">${d} gün kaldı</span>` : `<span class="tag off">bitti</span>`) : "",
      st ? `<span class="tag ${st.days != null && st.days <= 5 ? "bad" : "off"}">${st.left} adet${st.days != null ? ` · ~${st.days} gün` : ""}</span>` : "",
    ].join("");
    return `<div class="med ${m.paused ? "paused" : ""}" data-edit="${m.id}" style="--c:${m.color || COLORS[i % COLORS.length]}">
      <div class="pill"></div>
      <div class="info"><div class="nm">${esc(m.name)}</div>
      <div class="sub">${esc([m.dose, schedText(m)].filter(Boolean).join(" · "))}</div>
      ${m.notes ? `<div class="sub">📝 ${esc(m.notes)}</div>` : ""}
      <div class="tags">${tags}</div></div></div>`;
  }).join("") : n ? "" : `<p class="muted" style="text-align:center;padding:20px">İlaç listesi boş. Reçetenin ya da kutunun fotoğrafını çek, ben okuyayım.</p>`;
}
$("#medList").addEventListener("click", (e) => {
  const el = e.target.closest("[data-edit]");
  if (el) openMedForm(S.state.meds.find((m) => m.id === el.dataset.edit));
});

// ---------- form ----------
let F = null; // düzenlenen taslak
let onFormSave = null;
function openMedForm(med, opts = {}) {
  F = med ? structuredClone(med) : { id: "", name: "", dose: "1 tablet", food: "tok", everyN: 1, start: ymd(), times: computeTimes(1, "tok") };
  F.perDay = F.times.length;
  onFormSave = opts.onSave || null;
  const f = $("#medForm");
  $("#medFormTitle").textContent = med?.id ? "İlacı düzenle" : "İlaç ekle";
  f.name.value = F.name; f.dose.value = F.dose || ""; f.start.value = F.start || ymd();
  f.days.value = F.days || ""; f.stock.value = F.stock ?? ""; f.notes.value = F.notes || "";
  $("#btnDelete").hidden = !med?.id || !!opts.onSave;
  $("#btnPause").hidden = !med?.id || !!opts.onSave;
  $("#btnPause").textContent = F.paused ? "Devam ettir" : "Duraklat";
  drawChips();
  $("#medDialog").showModal();
  if (!med) setTimeout(() => f.name.focus(), 50);
}
function drawChips() {
  $("#perDayChips").innerHTML = [1, 2, 3, 4, 5, 6].map((n) => `<button type="button" data-n="${n}" class="${F.perDay === n ? "on" : ""}">${n}</button>`).join("");
  $("#foodChips").innerHTML = Object.entries(FOOD).map(([k, v]) => `<button type="button" data-food="${k}" class="${F.food === k ? "on" : ""}">${v.lbl}</button>`).join("");
  $("#everyChips").innerHTML = EVERY.map(([n, l]) => `<button type="button" data-every="${n}" class="${(F.everyN || 1) === n ? "on" : ""}">${l}</button>`).join("");
  $("#timeInputs").innerHTML = F.times.map((t, i) => `<input type="time" value="${t}" data-ti="${i}" required>`).join("");
}
$("#medForm").addEventListener("click", (e) => {
  const b = e.target.closest("button[type=button]");
  if (!b) return;
  if (b.dataset.n) { F.perDay = +b.dataset.n; F.times = computeTimes(F.perDay, F.food); drawChips(); }
  else if (b.dataset.food) { F.food = b.dataset.food; F.times = computeTimes(F.perDay, F.food); drawChips(); }
  else if (b.dataset.every) { F.everyN = +b.dataset.every; drawChips(); }
});
$("#timeInputs").addEventListener("change", (e) => {
  const i = e.target.dataset.ti;
  if (i != null && e.target.value) F.times[i] = e.target.value;
});
$("#medForm").addEventListener("submit", (e) => {
  const f = e.target;
  if (e.submitter?.value !== "save") return;
  F.name = f.name.value.trim();
  if (!F.name) { e.preventDefault(); return; }
  F.dose = f.dose.value.trim();
  F.start = f.start.value || ymd();
  F.days = f.days.value ? +f.days.value : null;
  F.notes = f.notes.value.trim();
  const newStock = f.stock.value === "" ? null : +f.stock.value;
  const old = S.state.meds.find((m) => m.id === F.id);
  if (newStock !== (old ? stockInfo(old)?.left ?? null : null)) { F.stock = newStock; F.stockAt = ymd(); }
  F.times = [...new Set($$("#timeInputs input").map((x) => x.value).filter(Boolean))].sort();
  delete F.perDay;
  if (onFormSave) { onFormSave(F); return; }
  if (old) { upsertMed(F); toast("Güncellendi"); return; }
  addDraft(F);
  toast(`${F.name} listeye alındı. Bitince "Planı oluştur"a bas.`);
});
function upsertMed(m) {
  if (!m.id) {
    m.id = Math.random().toString(36).slice(2, 10);
    m.color = COLORS[S.state.meds.length % COLORS.length];
    m.created = Date.now();
    S.state.meds.push(m);
  } else {
    const i = S.state.meds.findIndex((x) => x.id === m.id);
    if (i >= 0) S.state.meds[i] = m; else S.state.meds.push(m);
  }
  save();
  renderAll();
}
$("#btnDelete").onclick = () => {
  if (!confirm(`${F.name} silinsin mi? Hatırlatmaları da durur.`)) return;
  S.state.meds = S.state.meds.filter((m) => m.id !== F.id);
  save(); renderAll(); $("#medDialog").close();
};
$("#btnPause").onclick = () => {
  const m = S.state.meds.find((x) => x.id === F.id);
  m.paused = !m.paused;
  save(); renderAll(); $("#medDialog").close();
  toast(m.paused ? "Duraklatıldı — bildirim gelmeyecek" : "Devam ediyor");
};
$$("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
$$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

$("#btnManual").onclick = () => openMedForm(null);
$("#btnPhoto").onclick = () => $("#photoInput").click();
$("#btnGallery").onclick = () => $("#photoInputGallery").click();
$("#photoInput").onchange = $("#photoInputGallery").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) readPhoto(f); };

// ---------- plan onayı ----------
function addDraft(m) {
  delete m._on;
  // saatler elle / reçeteden geldiyse öğün saati değişince dokunma
  m._fixed = m.times.join() !== computeTimes(m.times.length, m.food).join();
  m.id = "d" + Math.random().toString(36).slice(2, 10);
  S.draft.push(m);
  persist();
  renderMeds();
}
let AI = null, aiBusy = false, aiRun = 0; // internet araştırması sonucu
function openPlan() {
  drawPlan();
  $("#planDialog").showModal();
  research();
}
async function research() {
  const run = ++aiRun;
  AI = null; aiBusy = true;
  drawPlan();
  const meds = S.draft.map((m) => ({ id: m.id, name: m.name, dose: m.dose, food: m.food, everyN: m.everyN, perDay: m.times.length, ...(m._fixed ? { fixedTimes: m.times } : {}) }));
  let res;
  try { res = await api("/plan", { method: "POST", body: { meds, meals: S.state.meals, noB: !!S.state.noB } }); }
  catch (e) { res = { error: e.message === "Failed to fetch" ? "İnternete ulaşılamadı." : e.message }; }
  if (run !== aiRun) return;
  aiBusy = false; AI = res;
  for (const r of res.meds || []) {
    const m = S.draft.find((x) => x.id === r.id);
    if (m) { m.times = r.times; m._why = r.reason; }
  }
  persist();
  drawPlan();
}
function drawResearch() {
  const box = $("#aiBox");
  if (aiBusy) { box.innerHTML = `<div class="banner plan-note">🔎 Prospektüsler araştırılıyor, ara süreleri hesaplanıyor… (1 dakika sürebilir)</div>`; return; }
  if (!AI) { box.innerHTML = `<button type="button" class="btn replan" data-research>İnternetten araştırıp yeniden planla</button>`; return; }
  if (AI.error) { box.innerHTML = `<div class="banner warn plan-note">${esc(AI.error)}</div><button type="button" class="btn replan" data-research>Tekrar dene</button>`; return; }
  const ul = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  box.innerHTML =
    (AI.searched ? "" : `<div class="banner warn plan-note">Resmi prospektüs bulunamadı; bu plan yalnız yapay zekânın genel bilgisine dayanıyor.</div>`) +
    (AI.spacing?.length ? `<div class="banner plan-note"><b>Aralarındaki süre</b>${ul(AI.spacing)}</div>` : "") +
    (AI.warnings?.length ? `<div class="banner warn plan-note"><b>Dikkat</b>${ul(AI.warnings)}</div>` : "") +
    (AI.sources?.length ? `<p class="muted src">Kaynaklar: ${AI.sources.map((s) => `<a href="${esc(/^https:/.test(s.url) ? s.url : "#")}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(" · ")}</p>` : "") +
    `<p class="muted src">Bu plan yapay zekâ araştırmasıdır, hata yapabilir. Onaylamadan önce eczacına göster.</p>`;
}
function drawPlan() {
  $$("#planDialog [data-meal]").forEach((x) => (x.value = S.state.meals[x.dataset.meal]));
  $("#planNoB").checked = !!S.state.noB;
  $("#planBLbl").textContent = S.state.noB ? "Kalkış" : "Kahvaltı";
  drawResearch();
  const slots = new Map();
  for (const m of S.draft) for (const t of m.times) (slots.get(t) || slots.set(t, []).get(t)).push(m);
  $("#planList").innerHTML = [...slots.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([t, meds]) => `
    <div class="slot"><div class="slot-time">${t}</div><div class="slot-box">${meds.map((m) => `
      <div class="dose"><div class="info"><div class="nm">${esc(m.name)}</div>
        <div class="sub">${esc([m.dose, FOOD[m.food].lbl.toLowerCase(), m.everyN > 1 ? m.everyN + " günde bir" : "", m.days ? m.days + " gün" : ""].filter(Boolean).join(" · "))}</div>${m._why ? `<div class="why">${esc(m._why)}</div>` : ""}</div>
        <button type="button" class="link" data-pedit="${m.id}">Düzenle</button>
        <button type="button" class="x" data-pdel="${m.id}" aria-label="Çıkar">✕</button></div>`).join("")}
    </div></div>`).join("");
  $("#btnApprove").disabled = !S.draft.length || aiBusy;
}
$("#planDialog").addEventListener("change", (e) => {
  const k = e.target.dataset.meal;
  if (e.target.id === "planNoB") S.state.noB = e.target.checked;
  else if (k && e.target.value) S.state.meals[k] = e.target.value;
  else return;
  aiRun++; AI = null; aiBusy = false;
  for (const m of S.draft) { delete m._why; if (!m._fixed) m.times = computeTimes(m.times.length, m.food); }
  save();
  drawPlan();
});
$("#aiBox").addEventListener("click", (e) => { if (e.target.closest("[data-research]")) research(); });
$("#planList").addEventListener("click", (e) => {
  const ed = e.target.closest("[data-pedit]"), del = e.target.closest("[data-pdel]");
  if (del) {
    S.draft = S.draft.filter((m) => m.id !== del.dataset.pdel);
    persist(); drawPlan(); renderMeds();
    if (!S.draft.length) $("#planDialog").close();
  } else if (ed) {
    const i = S.draft.findIndex((m) => m.id === ed.dataset.pedit);
    openMedForm(S.draft[i], { onSave: (m) => {
      m._fixed = m.times.join() !== computeTimes(m.times.length, m.food).join();
      S.draft[i] = m; persist(); drawPlan(); renderMeds();
    } });
  }
});
// kayıtlı ilaçları öğün saatlerine göre yeniden planla (onaylanana kadar eski saatler geçerli)
$("#btnReplan").onclick = () => {
  S.draft = S.state.meds.filter((m) => !m.paused).map((m) => ({ ...structuredClone(m), times: computeTimes(m.times.length, m.food), _fixed: false }));
  openPlan();
};
$("#planDialog").addEventListener("close", () => {
  // yeniden planlama vazgeçilirse kopyaları at
  const ids = new Set(S.state.meds.map((m) => m.id));
  S.draft = S.draft.filter((m) => !ids.has(m.id));
  persist(); renderMeds();
});
$("#btnApprove").onclick = async () => {
  const list = S.draft;
  S.draft = [];
  for (const m of list) { delete m._fixed; delete m._why; if (!S.state.meds.some((x) => x.id === m.id)) m.id = ""; upsertMed(m); }
  $("#planDialog").close();
  go("today");
  toast("Onaylandı. Her gün bu saatlerde hatırlatacağım.");
  if ((await notifState()) === "off") await enablePush();
};

// ---------- fotoğraf → ilaçlar ----------
async function shrink(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}
let RX = [];
async function readPhoto(file) {
  const dlg = $("#rxDialog");
  $("#rxFoot").hidden = true;
  let data;
  try { data = await shrink(file); } catch { toast("Fotoğraf açılamadı"); return; }
  $("#rxBody").innerHTML = `<div class="loading"><div class="scan"><img src="${data}" alt=""></div>Reçete okunuyor…<br><small>10–20 saniye sürebilir</small></div>`;
  dlg.showModal();
  try {
    const r = await api("/analyze", { method: "POST", body: { image: data } });
    RX = (r.meds || []).map((x) => {
      const food = FOOD[x.food] ? x.food : "farketmez";
      const perDay = Math.max(1, Math.min(8, x.perDay || 1));
      const times = (x.times || []).filter((t) => /^\d{1,2}:\d\d$/.test(t)).map((t) => t.padStart(5, "0"));
      return {
        id: "", name: x.name, dose: x.dose || "", food, everyN: x.everyN > 0 ? x.everyN : 1,
        days: x.days > 0 ? x.days : null, notes: x.notes || "", start: ymd(),
        times: times.length === perDay ? times.sort() : computeTimes(perDay, food), _on: true,
      };
    });
    drawRx(r.warning);
  } catch (e) {
    $("#rxBody").innerHTML = `<div class="rx-warn">${esc(e.message === "Failed to fetch" ? "Sunucuya ulaşılamadı. İnternetini kontrol et." : e.message)}</div><p class="muted">İpucu: Yazıyı düz ve aydınlık bir yerde, yakından çek.</p>`;
  }
}
function drawRx(warning) {
  $("#rxBody").innerHTML = (warning ? `<div class="rx-warn">⚠️ ${esc(warning)}</div>` : "") +
    (RX.length ? `<p class="muted" style="margin-top:0">Kontrol et, yanlış olanı düzelt. Saatler öğün saatlerine göre ayarlandı.</p>` : `<div class="rx-warn">Fotoğrafta ilaç bulunamadı.</div>`) +
    RX.map((m, i) => `<label class="rx"><input type="checkbox" data-rx="${i}" ${m._on ? "checked" : ""}>
      <div><div class="nm">${esc(m.name)}</div><div class="sub">${esc([m.dose, schedText(m), m.days ? m.days + " gün" : "sürekli"].filter(Boolean).join(" · "))}</div>
      <div class="sub">⏰ ${m.times.join(", ")}</div>${m.notes ? `<div class="sub">📝 ${esc(m.notes)}</div>` : ""}</div>
      <button type="button" class="edit" data-rxedit="${i}">Düzenle</button></label>`).join("");
  $("#rxFoot").hidden = !RX.length;
}
$("#rxBody").addEventListener("change", (e) => { const i = e.target.dataset.rx; if (i != null) RX[i]._on = e.target.checked; });
$("#rxBody").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rxedit]");
  if (!b) return;
  e.preventDefault();
  const i = +b.dataset.rxedit;
  openMedForm(RX[i], { onSave: (m) => { RX[i] = { ...m, _on: true }; drawRx(); } });
});
$("#btnRxSave").onclick = () => {
  const pick = RX.filter((m) => m._on);
  for (const m of pick) addDraft(m);
  $("#rxDialog").close();
  if (pick.length) openPlan();
};

// ---------- bildirimler ----------
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let swReg = null;

async function initSW() {
  if (!("serviceWorker" in navigator)) return;
  swReg = await navigator.serviceWorker.register("sw.js");
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.type === "refresh") pullLog(); });
}
function pushSupported() { return "PushManager" in window && "Notification" in window && "serviceWorker" in navigator; }

async function notifState() {
  if (isIOS && !standalone) return "install";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = swReg && (await swReg.pushManager.getSubscription());
  if (Notification.permission === "granted" && sub) return "on";
  return "off";
}
async function renderNotif() {
  const st = await notifState();
  const ib = $("#installBanner"), nb = $("#notifBanner");
  ib.hidden = st !== "install";
  ib.innerHTML = `<b>iPhone'da bildirim için önce ana ekrana ekle</b>Safari'de alttaki <b style="display:inline">Paylaş</b> (□↑) düğmesine bas → <b style="display:inline">Ana Ekrana Ekle</b>. Sonra uygulamayı ana ekrandaki simgeden aç.`;
  nb.hidden = !(st === "off" || st === "denied") || !S.state.meds.length;
  nb.innerHTML = st === "denied"
    ? `<b>Bildirimler engelli</b>Telefon ayarlarından bu uygulamaya bildirim izni ver.`
    : `<b>Bildirimler kapalı</b>İlaç saatinde haber verebilmem için izin ver.<br><button class="btn primary" id="bannerEnable">Bildirimleri aç</button>`;
  $("#bannerEnable")?.addEventListener("click", enablePush);
  $("#notifStatus").textContent = {
    on: "✅ Açık. İlaç saatinde bu telefona bildirim gelecek.",
    off: "Kapalı.",
    denied: "Engellendi. Telefon ayarlarından izin ver.",
    install: "iPhone'da önce Safari → Paylaş → Ana Ekrana Ekle, sonra simgeden aç.",
    unsupported: "Bu tarayıcı bildirim desteklemiyor. Android'de Chrome, iPhone'da Safari kullan.",
  }[st];
  $("#btnEnable").hidden = st === "on" || st === "install" || st === "unsupported";
  $("#btnTest").hidden = st !== "on";
}
async function enablePush() {
  try {
    if (!swReg) await initSW();
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { renderNotif(); return; }
    const { key } = await api("/vapid");
    const sub = (await swReg.pushManager.getSubscription()) || await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
    await syncUp();
    await api("/sub", { method: "POST", body: { sub: sub.toJSON() } });
    toast("Bildirimler açıldı");
  } catch (e) {
    toast("Açılamadı: " + e.message);
  }
  renderNotif();
}
function b64ToU8(s) {
  const p = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
$("#btnEnable").onclick = enablePush;
$("#btnTest").onclick = async () => {
  try {
    const sub = await swReg.pushManager.getSubscription();
    if (sub) await api("/sub", { method: "POST", body: { sub: sub.toJSON() } });
    const r = await api("/test", { method: "POST" });
    toast(r.sent ? "Gönderildi — birkaç saniye içinde gelir" : "Kayıtlı cihaz yok, bildirimleri yeniden aç");
  } catch (e) { toast(e.message); }
};

// ---------- ayarlar ----------
function renderSettings() {
  const st = S.state;
  $("#mealB").value = st.meals.b; $("#mealL").value = st.meals.l; $("#mealD").value = st.meals.d; $("#mealN").value = st.meals.n;
  $("#offAc").value = st.offAc; $("#offTok").value = st.offTok;
  $("#optRemind").checked = st.remind !== false;
  $("#myCode").textContent = S.key;
}
["#mealB", "#mealL", "#mealD", "#mealN"].forEach((id, i) => $(id).addEventListener("change", (e) => {
  if (!e.target.value) return;
  S.state.meals["bldn"[i]] = e.target.value;
  save();
}));
$("#offAc").onchange = (e) => { S.state.offAc = +e.target.value; save(); };
$("#offTok").onchange = (e) => { S.state.offTok = +e.target.value; save(); };
$("#optRemind").onchange = (e) => { S.state.remind = e.target.checked; save(); };
$("#btnReflow").onclick = () => {
  if (!confirm("Bütün ilaçların saatleri öğün saatlerine göre yeniden hesaplanacak. Elle değiştirdiğin saatler de değişir. Devam?")) return;
  for (const m of S.state.meds) m.times = computeTimes(m.times.length, m.food);
  save(); renderAll(); toast("Saatler güncellendi");
};
$("#btnCopy").onclick = async () => { try { await navigator.clipboard.writeText(S.key); toast("Kopyalandı"); } catch { toast("Kopyalanamadı, elle seç"); } };
$("#btnRestore").onclick = async () => {
  const k = (prompt("Kurtarma kodunu yapıştır:") || "").trim();
  if (!k) return;
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(k)) return toast("Kod geçersiz");
  const old = S.key;
  S.key = k;
  try {
    const r = await api("/state");
    if (!r.state) { S.key = old; return toast("Bu koda ait kayıt bulunamadı"); }
    S.state = { ...S.state, ...r.state }; S.updated = r.updated; S.log = {};
    persist();
    if ((await notifState()) === "on") await enablePush();
    await pullLog();
    renderAll();
    toast("Giriş yapıldı");
  } catch (e) { S.key = old; toast(e.message); }
};

// ---------- gezinme ----------
function go(tab) {
  if (tab === "add") { go("meds"); return; }
  $$(".tab").forEach((s) => (s.hidden = s.id !== "tab-" + tab));
  $$(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  if (tab === "settings") renderSettings();
  scrollTo(0, 0);
}
$$(".tabs button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
document.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); });

let toastT;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200);
}
function renderAll() { renderToday(); renderMeds(); renderNotif(); }

// ---------- açılış ----------
(async function start() {
  renderAll();
  await initSW().catch(() => {});
  renderNotif();
  try {
    const r = await api("/state");
    if (r.state && (r.updated > S.updated || (!S.state.meds.length && r.state.meds?.length))) {
      S.state = { ...S.state, ...r.state }; S.updated = r.updated; persist(); renderAll();
    } else if (S.dirty || (!r.state && S.state.meds.length) || (r.updated || 0) < S.updated) {
      await syncUp(); S.dirty = false; persist();
    }
  } catch {}
  await pullLog();
  // aboneliği tazele (iOS bazen yeniler)
  if ((await notifState()) === "on") {
    const sub = await swReg.pushManager.getSubscription();
    api("/sub", { method: "POST", body: { sub: sub.toJSON() } }).catch(() => {});
  }
  // bildirimden gelindiyse o saate git
  const p = new URLSearchParams(location.search);
  if (p.get("t")) {
    const el = document.getElementById("slot-" + p.get("t").replace(":", ""));
    el?.scrollIntoView({ block: "center" });
    history.replaceState(null, "", location.pathname);
  }
})();
setInterval(renderToday, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderToday(); pullLog(); } });
