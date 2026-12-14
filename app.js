// 理由でおぼえる知識ドリル
// しくみ：
//  ・間隔反復：正解するたびに次の出題日をのばす（翌日→3日後→7日後→14日後）。5段目で「卒業」。
//  ・段階的な思い出し：はじめは4択、2段目からは選択肢なしで思い出してから答えを見る（自己採点）。
//  ・まちがえた問題は同じ回のうちにもう一度出す。
//  ・「わからない」ボタンで当てずっぽうをふせぐ。
//  ・新しい問題は出題の多いもの（優先度1）から順に出す。
{
const MODS = window.MODULES, RAW = window.QUESTIONS;
const INT = [0, 1, 3, 7, 14];          // 段ごとの次回までの日数
const GRAD = 5;                         // この段に達したら卒業
const RECALL_FROM = 2;                  // この段から思い出し形式
const SESSION = 10;
const KEY = "oboeru-v1";

const hash = s => { let h = 5381; for (const c of s) h = (h * 33 + c.codePointAt(0)) >>> 0; return h.toString(36); };
const ITEMS = RAW.map(it => ({ lv: 1, ...it, id: it.m + "-" + hash(it.q) }));
const ansText = it => it.type === "seq" ? it.order.join(" → ") : it.type === "ms" ? it.ok.join("・") : it.a;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const dnum = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const today = () => dnum(new Date());
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return dnum(d); };

// ---- 保存 ----
let DB = { items: {}, sel: Object.keys(MODS), goal: 20, exam: "2027-02-01", log: {}, hard: "auto" };
try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) DB = { ...DB, ...v }; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) {} };
const st = it => DB.items[it.id];
const isDue = it => { const s = st(it); return s && s.box < GRAD && s.due <= today(); };
const isDone = it => { const s = st(it); return s && s.box >= GRAD; };
const logToday = () => { const k = today(); DB.log[k] = (DB.log[k] || 0) + 1; };

// 本番レベルの解放：その分野の基本問題の半分以上が段2（2回正解）以上になったら
const unlocked = m => {
  if (DB.hard === "on") return true;
  const b = ITEMS.filter(i => i.m === m && i.lv === 1);
  return b.filter(i => st(i) && st(i).box >= 2).length >= b.length / 2;
};
// ---- ホーム ----
function streak() {
  let n = 0; const d = new Date();
  if (!DB.log[dnum(d)]) d.setDate(d.getDate() - 1);
  while (DB.log[dnum(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderHome() {
  const sel = new Set(DB.sel);
  const due = ITEMS.filter(isDue).length, done = ITEMS.filter(isDone).length;
  const doneToday = DB.log[today()] || 0;
  let left = "";
  const ex = new Date(DB.exam + "T00:00:00");
  if (!isNaN(ex)) { const n = Math.ceil((ex - new Date()) / 864e5); if (n >= 0) left = n; }
  $("stats").innerHTML = [
    ["本番まで", left === "" ? "—" : left + "日"],
    ["今日の復習", due + "問"],
    ["今日といた数", `${doneToday} / ${DB.goal}`],
    ["連続日数", streak() + "日"],
    ["卒業", `${done} / ${ITEMS.length}`]
  ].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("");
  $("goalbar").style.width = Math.min(100, doneToday / DB.goal * 100) + "%";
  $("mods").innerHTML = Object.entries(MODS).map(([k, n]) => {
    const its = ITEMS.filter(i => i.m === k), hd = its.filter(i => i.lv === 2).length;
    const g = its.filter(isDone).length, y = its.filter(i => st(i) && !isDone(i)).length, d = its.filter(isDue).length;
    return `<button class="mod" data-k="${k}" aria-pressed="${sel.has(k)}"><b>${n}</b><span class="bar"><i class="g" style="width:${g / its.length * 100}%"></i><i class="y" style="width:${y / its.length * 100}%"></i></span><small>${its.length}問・卒業${g}・復習${d}${hd ? (unlocked(k) ? "・本番レベル解放" : "・本番レベル" + hd + "問は基本の半分を2回正解で解放") : ""}</small></button>`;
  }).join("");
  const sp = ITEMS.filter(i => sel.has(i.m) && st(i) && st(i).box >= 3).length;
  $("speed").disabled = sp < 5;
  $("speedn").textContent = sp < 5 ? "（段3以上の問題が5問たまると使えます）" : `（対象 ${sp}問）`;
  $("pick").textContent = sel.size ? "" : "分野を1つ以上えらんでください";
}
$("mods").addEventListener("click", e => {
  const b = e.target.closest(".mod"); if (!b) return;
  const s = new Set(DB.sel), k = b.dataset.k; s.has(k) ? s.delete(k) : s.add(k);
  DB.sel = [...s]; save(); renderHome();
});
$("all").onclick = () => { DB.sel = Object.keys(MODS); save(); renderHome(); };
$("none").onclick = () => { DB.sel = []; save(); renderHome(); };

// ---- 出題 ----
let Q = [], qi = 0, res = [], mode = "learn", timer = 0, t0 = 0, answered = false, retried = new Set();
function pickLearn() {
  const sel = new Set(DB.sel), pool = ITEMS.filter(i => sel.has(i.m));
  const due = shuffle(pool.filter(isDue)).sort((a, b) => st(a).box - st(b).box);
  const fresh = pool.filter(i => !st(i) && (i.lv === 1 || unlocked(i.m)));
  const byPri = [1, 2, 3].flatMap(p => [...shuffle(fresh.filter(i => i.pri === p && i.lv === 1)), ...shuffle(fresh.filter(i => i.pri === p && i.lv === 2))]);
  const soon = pool.filter(i => st(i) && !isDone(i) && !isDue(i)).sort((a, b) => st(a).due - st(b).due);
  // 復習を最大7問、新しい問題を少なくとも3問（復習が少なければ新しい問題で埋める）
  const d = due.slice(0, 7), n = byPri.slice(0, SESSION - d.length);
  return shuffle([...d, ...n, ...soon].slice(0, SESSION));
}
function start(m) {
  if (!DB.sel.length) { renderHome(); return; }
  mode = m;
  if (m === "hard") {
    const sel = new Set(DB.sel), pool = ITEMS.filter(i => sel.has(i.m) && i.lv === 2);
    const due = shuffle(pool.filter(isDue));
    const fresh = [1, 2, 3].flatMap(p => shuffle(pool.filter(i => !st(i) && i.pri === p)));
    const soon = pool.filter(i => st(i) && !isDone(i) && !isDue(i)).sort((a, b) => st(a).due - st(b).due);
    Q = shuffle([...due, ...fresh, ...soon].slice(0, SESSION));
  } else if (m === "speed") {
    const sel = new Set(DB.sel);
    Q = shuffle(ITEMS.filter(i => sel.has(i.m) && i.type === "mc" && st(i) && st(i).box >= 3)).slice(0, 15);
  } else Q = pickLearn();
  if (!Q.length) { $("pick").textContent = "えらんだ分野はすべて卒業しています。別の分野をえらぶか、スピードチェックへ。"; return; }
  qi = 0; res = []; retried = new Set(); show("quiz"); ask();
}
function show(id) { for (const s of ["home", "quiz", "done", "notes"]) $(s).hidden = s !== id; window.scrollTo(0, 0); }
function formatOf(it) {
  if (it.type === "seq") return "seq";
  if (it.type === "ms") return "ms";
  if (mode === "speed") return "mc";
  const s = st(it); return s && s.box >= RECALL_FROM ? "recall" : "mc";
}
function ask() {
  const it = Q[qi]; answered = false; clearInterval(timer);
  $("qn").textContent = `${qi + 1} / ${Q.length}`;
  $("qtag").textContent = MODS[it.m] + (it.lv === 2 ? "・本番レベル" : "") + (it.pri === 1 ? "・最重要" : "");
  $("qtag").classList.toggle("hard", it.lv === 2);
  $("qq").textContent = it.q;
  $("fb").hidden = true; $("next").hidden = true; $("tbar").hidden = mode !== "speed";
  const f = formatOf(it); $("area").dataset.f = f;
  if (f === "mc") {
    $("area").innerHTML = `<div class="chs">${shuffle([it.a, ...it.x]).map((c, i) => `<button class="ch" data-c="${esc(c)}"><span class="k">${i + 1}</span>${esc(c)}</button>`).join("")}<button class="ch idk" data-c="__idk">わからない</button></div>`;
  } else if (f === "ms") {
    $("area").innerHTML = `<p class="hint">あてはまるものを<b>すべて</b>えらんでから「決定」。</p><div class="chs">${shuffle([...it.ok, ...it.ng]).map(c => `<button class="ch tg" data-t="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join("")}</div><div class="row"><button class="go" id="msok">決定</button><button class="ghost" id="msidk">わからない</button></div>`;
    $("msok").onclick = () => judgeMs(false);
    $("msidk").onclick = () => judgeMs(true);
  } else if (f === "recall") {
    $("area").innerHTML = `<p class="hint">答えを頭の中で（できれば声に出して）言ってから、ボタンをおしてください。</p><button class="go" id="reveal">答えを見る</button>`;
    $("reveal").onclick = reveal;
  } else {
    $("area").innerHTML = `<p class="hint">古い・早いものから順にタップ。まちがえたら「やり直し」。</p><ol class="seqpick" id="picked"></ol><div class="seqbtns">${shuffle(it.order).map(c => `<button class="ch" data-s="${esc(c)}">${esc(c)}</button>`).join("")}</div><button class="ghost" id="seqreset">やり直し</button>`;
    $("seqreset").onclick = () => ask();
  }
  t0 = Date.now();
  if (mode === "speed") {
    const lim = 10000; $("tfill").style.width = "100%";
    timer = setInterval(() => { const r = 1 - (Date.now() - t0) / lim; $("tfill").style.width = Math.max(0, r * 100) + "%"; if (r <= 0) { clearInterval(timer); judge(false, "時間切れ"); } }, 100);
  }
}
$("area").addEventListener("click", e => {
  if (answered) return;
  const it = Q[qi];
  const b = e.target.closest(".ch"); if (!b) return;
  if (b.dataset.t !== undefined) { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); return; }
  if (b.dataset.c !== undefined) {
    const ok = b.dataset.c === it.a;
    for (const c of $("area").querySelectorAll(".ch")) if (c.dataset.c === it.a) c.classList.add("ok");
    if (!ok) b.classList.add("ng");
    judge(ok, b.dataset.c === "__idk" ? "わからない" : "");
  } else if (b.dataset.s !== undefined) {
    const picked = $("picked"), n = picked.children.length;
    const ok = b.dataset.s === it.order[n];
    picked.insertAdjacentHTML("beforeend", `<li class="${ok ? "ok" : "ng"}">${esc(b.dataset.s)}</li>`);
    b.disabled = true;
    if (!ok) { judge(false, ""); return; }
    if (n + 1 === it.order.length) judge(true, "");
  }
});
function judgeMs(idk) {
  if (answered) return;
  const it = Q[qi], ok = new Set(it.ok);
  let all = !idk;
  for (const c of $("area").querySelectorAll(".tg")) {
    const on = c.getAttribute("aria-pressed") === "true", t = c.dataset.t;
    if (ok.has(t)) c.classList.add(on ? "ok" : "miss");
    else if (on) c.classList.add("ng");
    if (on !== ok.has(t)) all = false;
    c.disabled = true;
  }
  $("msok").remove(); $("msidk").remove();
  judge(all, idk ? "わからない" : "");
}
function reveal() {
  const it = Q[qi];
  $("area").innerHTML = `<div class="ans">${esc(ansText(it))}</div><div class="self"><button class="go" data-r="1">言えた</button><button class="ng2" data-r="0">言えなかった</button></div>`;
  showFb(it, null);
  $("area").querySelector(".self").onclick = e => { const b = e.target.closest("button"); if (b) judge(b.dataset.r === "1", "", true); };
}
function judge(ok, note, selfGraded) {
  if (answered) return; answered = true; clearInterval(timer);
  const it = Q[qi], sec = Math.round((Date.now() - t0) / 1000);
  const s = DB.items[it.id] || { box: 0, due: 0, wrong: 0, n: 0 };
  s.n++; s.last = today();
  const first = !retried.has(it.id);
  if (ok) {
    // 同じ回のやり直しで正解しても段は上げない（翌日の確認にまわす）
    if (first) { s.box = Math.min(GRAD, s.box + 1); s.due = addDays(INT[Math.min(s.box, INT.length - 1)]); }
  } else {
    s.wrong++; s.box = 1; s.due = addDays(1);
    if (mode === "learn" && first) { retried.add(it.id); Q.splice(Math.min(qi + 4, Q.length), 0, it); }
  }
  DB.items[it.id] = s; logToday(); save();
  res.push({ it, ok, first });
  if (it.type === "seq" && !ok) {
    $("area").insertAdjacentHTML("beforeend", `<p class="hint">正しい順：</p><ol class="seqpick">${it.order.map(o => `<li class="ok">${esc(o)}</li>`).join("")}</ol>`);
  }
  if (selfGraded) { $("area").querySelector(".self").remove(); }
  showFb(it, ok, note, sec, s);
  $("next").hidden = false; $("next").focus();
}
function showFb(it, ok, note, sec, s) {
  const head = ok === null ? "" : ok ? `<b class="okt">正解！</b>` : `<b class="ngt">${note || "おしい"}　正解は「${esc(it.type === "seq" ? "上の順" : ansText(it))}」</b>`;
  const tail = s ? `<small>${sec}秒・${s.box >= GRAD ? "卒業！" : "次は" + (INT[Math.min(s.box, INT.length - 1)] || 1) + "日後"}${!ok && mode === "learn" && retried.has(it.id) ? "・このあともう一度出ます" : ""}</small>` : "";
  $("fb").innerHTML = `${head}<p><span class="lb">なぜ</span>${esc(it.why)}</p>${it.hook ? `<p><span class="lb hk">おぼえ方</span>${esc(it.hook)}</p>` : ""}${tail}`;
  $("fb").hidden = false;
}
$("next").onclick = () => { qi++; qi < Q.length ? ask() : finish(); };
function finish() {
  const firstRes = res.filter(r => r.first);
  const right = firstRes.filter(r => r.ok).length;
  $("score").textContent = `${right} / ${firstRes.length}`;
  const miss = [...new Map(res.filter(r => !r.ok).map(r => [r.it.id, r.it])).values()];
  $("msg").textContent = miss.length ? "まちがえた問題は、明日もう一度出ます。" : "全問正解！";
  $("tonight").hidden = !miss.length;
  $("tonightl").innerHTML = miss.slice(0, 3).map(i => `<li><b>${esc(i.q)}</b><span>${esc(ansText(i))}</span>${i.hook ? `<small>${esc(i.hook)}</small>` : ""}</li>`).join("");
  show("done"); renderHome();
}
$("learn").onclick = () => start("learn");
$("speed").onclick = () => start("speed");
$("hardb").onclick = () => start("hard");
$("again").onclick = () => start(mode);
for (const id of ["back", "quit", "nback"]) $(id).onclick = () => { show("home"); renderHome(); };

// ---- まちがいノート ----
function missList() {
  return ITEMS.filter(i => st(i) && st(i).wrong > 0 && !isDone(i)).sort((a, b) => st(b).wrong - st(a).wrong);
}
$("notesb").onclick = () => {
  const L = missList();
  $("nlist").innerHTML = L.length ? L.map(i => `<li><small>${esc(MODS[i.m])}・${st(i).wrong}回まちがい</small><b>${esc(i.q)}</b><span>${esc(ansText(i))}</span><p>${esc(i.why)}</p>${i.hook ? `<p class="hk">${esc(i.hook)}</p>` : ""}</li>`).join("") : "<li>まだありません。</li>";
  show("notes");
};
$("copy").onclick = async () => {
  const txt = missList().map(i => `【${MODS[i.m]}】${i.q}　→ ${ansText(i)}（${st(i).wrong}回）`).join("\n");
  try { await navigator.clipboard.writeText(txt || "まちがいはありません"); $("copied").textContent = "コピーしました"; }
  catch (e) { $("copied").textContent = "コピーできませんでした。一覧を長押しで選んでください"; }
};

// ---- 設定 ----
$("exam").value = DB.exam; $("goal").value = DB.goal; $("hardset").value = DB.hard;
$("hardset").onchange = e => { DB.hard = e.target.value; save(); renderHome(); };
$("exam").onchange = e => { DB.exam = e.target.value; save(); renderHome(); };
$("goal").onchange = e => { DB.goal = Math.max(5, +e.target.value || 20); save(); renderHome(); };
$("reset").onclick = () => { $("resetc").hidden = false; };
$("resetno").onclick = () => { $("resetc").hidden = true; };
$("resetyes").onclick = () => { DB.items = {}; DB.log = {}; save(); $("resetc").hidden = true; renderHome(); };

document.addEventListener("keydown", e => {
  if ($("quiz").hidden) return;
  if (e.key === "Enter" && !$("next").hidden) { e.preventDefault(); $("next").click(); return; }
  const n = +e.key;
  if (!answered && n >= 1 && n <= 7) { const c = $("area").querySelectorAll(".chs .ch")[n - 1]; c && c.click(); }
});
renderHome();
}
