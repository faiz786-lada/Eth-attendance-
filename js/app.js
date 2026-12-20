import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDatabase, ref, get, set, update, push, remove, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getDatabase(app);
const secAuth = getAuth(initializeApp(firebaseConfig, "secondary")); // creates users without logging the admin out

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const val = async p => { const s = await get(ref(db, p)); return s.exists() ? s.val() : null; };
const today = () => new Date().toISOString().slice(0, 10);
const STAFF = ["owner", "admin", "teacher"], STATUS = { present: "Present", absent: "Absent", late: "Late", half: "Half-day" };
let me = null, settingUp = false;

function toast(m, bad) { const t = $("#toast"); t.textContent = m; t.className = "show" + (bad ? " bad" : ""); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = "", 3500); }
const fail = e => { console.error(e); toast(({ "auth/invalid-credential": "Wrong email or password.", "auth/email-already-in-use": "That email is already registered.", "auth/weak-password": "Use a password with 6 or more characters.", "PERMISSION_DENIED": "You do not have permission for this action." })[e.code] || (String(e.message).includes("PERMISSION_DENIED") ? "You do not have permission for this action." : "Something went wrong: " + (e.message || e)), true); };
const audit = action => push(ref(db, "audit"), { by: me.uid, byName: me.name, role: me.role, action, at: serverTimestamp() });
const grade = p => p >= 90 ? "A+" : p >= 80 ? "A" : p >= 70 ? "B" : p >= 60 ? "C" : p >= 40 ? "D" : "F";
const pct = r => { const t = Object.values(r).length; return t ? Math.round(Object.values(r).reduce((a, s) => a + (s === "present" || s === "late" ? 1 : s === "half" ? .5 : 0), 0) / t * 100) : 0; };
const bar = p => `<div class="bar ${p < 75 ? "low" : ""}"><i style="width:${p}%"></i></div>`;

// ---------- Theme ----------
const setTheme = t => { document.documentElement.dataset.theme = t; $("#theme").textContent = t === "dark" ? "Light mode" : "Dark mode"; try { localStorage.setItem("eth-theme", t); } catch { } };
let saved = "light"; try { saved = localStorage.getItem("eth-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch { }
setTheme(saved);
$("#theme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

// ---------- Auth ----------
$("#loginForm").onsubmit = async e => { e.preventDefault(); try { await signInWithEmailAndPassword(auth, $("#email").value.trim(), $("#password").value); } catch (x) { fail(x); } };
$("#forgot").onclick = async () => { const m = $("#email").value.trim(); if (!m) return toast("Enter your email first.", true); try { await sendPasswordResetEmail(auth, m); toast("Password reset email sent."); } catch (x) { fail(x); } };
$("#showSetup").onclick = () => { $("#loginForm").classList.add("hidden"); $("#setupForm").classList.remove("hidden"); };
$("#backLogin").onclick = () => { $("#setupForm").classList.add("hidden"); $("#loginForm").classList.remove("hidden"); };
$("#logout").onclick = () => signOut(auth);
$("#menu").onclick = () => document.querySelector("aside").classList.toggle("open");

$("#setupForm").onsubmit = async e => {
  e.preventDefault(); settingUp = true;
  try {
    const c = await createUserWithEmailAndPassword(auth, $("#sEmail").value.trim(), $("#sPass").value);
    await set(ref(db, "meta/ownerUid"), c.user.uid); // rules allow this only once
    await set(ref(db, "users/" + c.user.uid), { name: $("#sName").value.trim(), email: $("#sEmail").value.trim(), role: "owner", status: "active", createdAt: serverTimestamp() });
    settingUp = false; boot(c.user);
  } catch (x) { settingUp = false; fail(x); }
};

onAuthStateChanged(auth, async u => {
  if (settingUp) return;
  if (!u) { me = null; $("#app").classList.add("hidden"); $("#auth").classList.remove("hidden"); try { if (!(await val("meta/ownerUid"))) $("#showSetup").classList.remove("hidden"); } catch { } return; }
  boot(u);
});

async function boot(u) {
  try {
    const p = await val("users/" + u.uid);
    if (!p || p.status === "suspended") { await signOut(auth); return toast(p ? "This account is suspended. Contact the school owner." : "No profile found for this account.", true); }
    me = { uid: u.uid, ...p };
    $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden"); $("#who").textContent = `${me.name} · ${me.role}`;
    const nav = NAV[me.role]; $("#nav").innerHTML = nav.map(([k, l]) => `<button data-v="${k}">${l}</button>`).join("");
    $("#nav").onclick = e => e.target.dataset.v && go(e.target.dataset.v);
    go(nav[0][0]);
  } catch (x) { fail(x); }
}

// ---------- Routing ----------
const NAV = {
  owner: [["home", "Overview"], ["users", "Users"], ["classes", "Classes"], ["attendance", "Attendance"], ["exams", "Exams & marks"], ["reports", "Reports"], ["idcards", "ID cards"], ["audit", "Activity log"]],
  admin: [["home", "Overview"], ["users", "Users"], ["classes", "Classes"], ["attendance", "Attendance"], ["exams", "Exams & marks"], ["reports", "Reports"], ["idcards", "ID cards"]],
  teacher: [["home", "Overview"], ["attendance", "Attendance"], ["exams", "Exams & marks"], ["reports", "Reports"], ["myid", "My ID card"]],
  student: [["myatt", "My attendance"], ["myres", "My results"], ["myid", "My ID card"]],
  parent: [["kids", "My children"]]
};
const VIEWS = { home: vHome, users: vUsers, classes: vClasses, attendance: vAttendance, exams: vExams, audit: vAudit, myatt: () => vAtt([me.uid]), myres: () => vRes([me.uid]), kids: vKids, myid: vMyId, idcards: vIds, reports: vReports };
async function go(v) {
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  document.querySelector("aside").classList.remove("open");
  $("#view").innerHTML = "<p>Loading…</p>";
  try { await VIEWS[v](); } catch (x) { $("#view").innerHTML = "<p>Could not load this page.</p>"; fail(x); }
}
const classOpts = (cl, sel) => Object.entries(cl || {}).map(([id, c]) => `<option value="${id}" ${id === sel ? "selected" : ""}>${esc(c.name)}</option>`).join("");

// ---------- Views ----------
async function vHome() {
  const us = Object.values(await val("users") || {}), n = r => us.filter(u => u.role === r).length;
  $("#view").innerHTML = `<h2>Welcome, ${esc(me.name)}</h2><div class="grid">${["admin", "teacher", "student", "parent"].map(r => `<div class="card stat"><b>${n(r)}</b><span>${r}s</span></div>`).join("")}</div>`;
}

async function vClasses() {
  const cl = await val("classes") || {};
  $("#view").innerHTML = `<h2>Classes</h2><form id="f" class="card row"><label>Class name<input id="cn" placeholder="Class 8 – A" required></label><button class="btn sm">Add class</button></form>
  <div class="card tw"><table><tr><th>Name</th><th></th></tr>${Object.entries(cl).map(([id, c]) => `<tr><td>${esc(c.name)}</td><td><button class="ghost" data-d="${id}">Delete</button></td></tr>`).join("") || "<tr><td>No classes yet. Add your first class above.</td></tr>"}</table></div>`;
  $("#f").onsubmit = async e => { e.preventDefault(); try { await push(ref(db, "classes"), { name: $("#cn").value.trim() }); await audit("Created class " + $("#cn").value.trim()); vClasses(); } catch (x) { fail(x); } };
  $("#view").onclick = async e => { const id = e.target.dataset.d; if (id && confirm("Delete this class?")) { try { await remove(ref(db, "classes/" + id)); await audit("Deleted class " + cl[id].name); vClasses(); } catch (x) { fail(x); } } };
}

async function vUsers() {
  const [us, cl] = [await val("users") || {}, await val("classes") || {}];
  const roles = me.role === "owner" ? ["admin", "teacher", "student", "parent"] : ["teacher", "student", "parent"];
  $("#view").innerHTML = `<h2>Users</h2><form id="f" class="card"><div class="row"><label>Full name<input id="n" required></label><label>Email<input id="e" type="email" required></label><label>Temporary password<input id="p" type="password" minlength="6" required></label></div><div class="row" style="margin-top:.8rem"><label>Role<select id="r">${roles.map(r => `<option>${r}</option>`).join("")}</select></label><label>Class (students)<select id="c"><option value="">–</option>${classOpts(cl)}</select></label><label>Child emails (parents, comma separated)<input id="k"></label><button class="btn sm">Create user</button></div></form>
  <div class="card tw"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr>${Object.entries(us).map(([id, u]) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${u.role}</td><td><span class="pill ${u.status}">${u.status}</span></td><td>${u.role === "owner" || id === me.uid ? "" : `${promo(u, id)}<button class="ghost" data-s="${id}">${u.status === "active" ? "Suspend" : "Activate"}</button> <button class="ghost" data-x="${id}">Remove</button>`}</td></tr>`).join("")}</table></div>`;
  $("#f").onsubmit = async e => {
    e.preventDefault();
    try {
      const role = $("#r").value, kids = {};
      if (role === "parent") for (const m of $("#k").value.split(",").map(s => s.trim().toLowerCase()).filter(Boolean)) { const k = Object.entries(us).find(([, u]) => u.role === "student" && u.email.toLowerCase() === m); if (!k) return toast("No student found with email " + m, true); kids[k[0]] = true; }
      const c = await createUserWithEmailAndPassword(secAuth, $("#e").value.trim(), $("#p").value); await signOut(secAuth);
      await set(ref(db, "users/" + c.user.uid), { name: $("#n").value.trim(), email: $("#e").value.trim(), role, status: "active", classId: role === "student" ? $("#c").value : null, children: role === "parent" ? kids : null, createdAt: serverTimestamp() });
      await audit(`Created ${role} account for ${$("#e").value.trim()}`); toast("User created."); vUsers();
    } catch (x) { fail(x); }
  };
  if (me.role === "owner") transferUI(us);
  $("#view").onclick = async e => {
    const s = e.target.dataset.s, x = e.target.dataset.x, a = e.target.dataset.a, rm = e.target.dataset.r;
    try {
      if (a && confirm(`Make ${us[a].name} an admin?`)) { await update(ref(db, "users/" + a), { role: "admin" }); await audit("Made " + us[a].email + " an admin"); vUsers(); }
      if (rm && confirm(`Remove admin access from ${us[rm].name}?`)) { await update(ref(db, "users/" + rm), { role: "teacher" }); await audit("Removed admin access from " + us[rm].email); vUsers(); }
      if (s) { const st = us[s].status === "active" ? "suspended" : "active"; await update(ref(db, "users/" + s), { status: st }); await audit(`Set ${us[s].email} to ${st}`); vUsers(); }
      if (x && confirm("Remove this user's profile? They will lose all access.")) { await remove(ref(db, "users/" + x)); await audit("Removed user " + us[x].email); vUsers(); }
    } catch (z) { fail(z); }
  };
}

async function vAttendance() {
  const [us, cl] = [await val("users") || {}, await val("classes") || {}];
  $("#view").innerHTML = `<h2>Mark attendance</h2><div class="card row"><label>Class<select id="c">${classOpts(cl)}</select></label><label>Date<input id="d" type="date" value="${today()}" max="${today()}"></label><button class="btn sm" id="all">Mark all present</button></div><div id="list" class="card tw"></div>`;
  let existing = {};
  const draw = async () => {
    const cid = $("#c").value, d = $("#d").value;
    const kids = Object.entries(us).filter(([, u]) => u.role === "student" && u.classId === cid && u.status === "active");
    existing = {}; for (const [id] of kids) existing[id] = await val(`attendance/byStudent/${id}/${d}`);
    $("#list").innerHTML = kids.length ? `<table><tr><th>Student</th><th>Status</th></tr>${kids.map(([id, u]) => `<tr><td>${esc(u.name)}</td><td><select data-id="${id}">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${existing[id] === k ? "selected" : ""}>${l}</option>`).join("")}</select></td></tr>`).join("")}</table><p><button class="btn sm" id="save">Save attendance</button></p>` : "<p>No active students in this class yet.</p>";
    if (kids.length) $("#save").onclick = async () => {
      const up = {}, cid = $("#c").value; let fixes = 0;
      document.querySelectorAll("#list select").forEach(s => { up[`attendance/byStudent/${s.dataset.id}/${d}`] = s.value; if (existing[s.dataset.id] && existing[s.dataset.id] !== s.value) fixes++; });
      try { await update(ref(db), up); await audit(`Saved attendance for ${cl[cid].name} on ${d}` + (fixes ? ` (${fixes} correction${fixes > 1 ? "s" : ""})` : "")); toast("Attendance saved."); } catch (x) { fail(x); }
    };
  };
  $("#c").onchange = $("#d").onchange = draw;
  $("#all").onclick = () => document.querySelectorAll("#list select").forEach(s => s.value = "present");
  if ($("#c").value) draw(); else $("#list").innerHTML = "<p>Create a class and add students first.</p>";
}

async function vAtt(ids) {
  const us = await Promise.all(ids.map(async id => [id, await val("users/" + id), await val("attendance/byStudent/" + id) || {}]));
  $("#view").innerHTML = "<h2>Attendance</h2>" + us.map(([id, u, r]) => {
    const p = pct(r), months = {}; Object.entries(r).forEach(([d, s]) => (months[d.slice(0, 7)] ??= {})[d] = s);
    return `<div class="card"><h3>${esc(u.name)}</h3><p><b>${p}%</b> overall · ${Object.keys(r).length} days recorded ${p < 75 && Object.keys(r).length ? "· <b>Low attendance</b>" : ""}</p>${bar(p)}<div class="tw"><table><tr><th>Month</th><th>Present</th><th>Absent</th><th>Late</th><th>Half-day</th><th>%</th></tr>${Object.entries(months).sort().reverse().map(([m, x]) => { const v = Object.values(x), c = s => v.filter(k => k === s).length; return `<tr><td>${m}</td><td>${c("present")}</td><td>${c("absent")}</td><td>${c("late")}</td><td>${c("half")}</td><td>${pct(x)}%</td></tr>`; }).join("") || "<tr><td>No attendance recorded yet.</td></tr>"}</table></div></div>`;
  }).join("");
}

async function vExams() {
  const [us, cl, ex] = [await val("users") || {}, await val("classes") || {}, await val("exams") || {}];
  $("#view").innerHTML = `<h2>Exams & marks</h2><form id="ef" class="card row"><label>New exam<input id="en" placeholder="Mid-term 2026" required></label><button class="btn sm">Add exam</button></form>
  <div class="card"><div class="row"><label>Exam<select id="x">${Object.entries(ex).map(([id, e]) => `<option value="${id}">${esc(e.name)}</option>`).join("")}</select></label><label>Class<select id="c">${classOpts(cl)}</select></label><label>Subject<input id="s" placeholder="Mathematics"></label><label>Max marks<input id="m" type="number" min="1" value="100"></label><button class="btn sm" id="load">Load students</button></div><div id="list" class="tw"></div></div>`;
  $("#ef").onsubmit = async e => { e.preventDefault(); try { await push(ref(db, "exams"), { name: $("#en").value.trim() }); await audit("Created exam " + $("#en").value.trim()); vExams(); } catch (x) { fail(x); } };
  $("#load").onclick = async () => {
    const x = $("#x").value, sub = $("#s").value.trim(), c = $("#c").value, kids = Object.entries(us).filter(([, u]) => u.role === "student" && u.classId === c);
    if (!x || !sub || !c) return toast("Choose an exam and class, and enter a subject.", true);
    const cur = {}; for (const [id] of kids) cur[id] = await val(`marks/${id}/${x}/${sub}`);
    $("#list").innerHTML = `<table><tr><th>Student</th><th>Marks</th></tr>${kids.map(([id, u]) => `<tr><td>${esc(u.name)}</td><td><input type="number" min="0" max="${$("#m").value}" data-id="${id}" value="${cur[id]?.score ?? ""}"></td></tr>`).join("") || "<tr><td>No students in this class.</td></tr>"}</table><p><button class="btn sm" id="sv">Save marks</button></p>`;
    if (kids.length) $("#sv").onclick = async () => {
      const up = {}, max = +$("#m").value; document.querySelectorAll("#list input").forEach(i => { if (i.value !== "") up[`marks/${i.dataset.id}/${x}/${sub}`] = { score: Math.min(+i.value, max), max }; });
      try { await update(ref(db), up); await audit(`Saved ${sub} marks for ${cl[c].name} (${ex[x].name})`); toast("Marks saved."); } catch (z) { fail(z); }
    };
  };
}

async function vRes(ids) {
  const ex = await val("exams") || {};
  const data = await Promise.all(ids.map(async id => [await val("users/" + id), await val("marks/" + id) || {}]));
  $("#view").innerHTML = "<h2>Results</h2>" + data.map(([u, m]) => `<div class="card"><h3>${esc(u.name)}</h3>${Object.entries(m).map(([e, subs]) => { const v = Object.entries(subs), t = v.reduce((a, [, s]) => a + s.score, 0), mx = v.reduce((a, [, s]) => a + s.max, 0), p = mx ? Math.round(t / mx * 100) : 0; return `<h4>${esc(ex[e]?.name || "Exam")}</h4><div class="tw"><table><tr><th>Subject</th><th>Marks</th></tr>${v.map(([n, s]) => `<tr><td>${esc(n)}</td><td>${s.score} / ${s.max}</td></tr>`).join("")}<tr><th>Total</th><th>${t} / ${mx} · ${p}% · Grade ${grade(p)}</th></tr></table></div>`; }).join("") || "<p>No results published yet.</p>"}<p><button class="ghost" onclick="print()">Print marksheet</button></p></div>`).join("");
}

async function vKids() {
  const k = Object.keys(me.children || {});
  if (!k.length) return $("#view").innerHTML = "<h2>My children</h2><p>No children are linked to your account yet. Ask the school office to link them.</p>";
  await vAtt(k); const a = $("#view").innerHTML; await vRes(k); $("#view").innerHTML = a + $("#view").innerHTML;
}

async function vAudit() {
  const l = Object.values(await val("audit") || {}).sort((a, b) => b.at - a.at).slice(0, 150);
  $("#view").innerHTML = `<h2>Activity log</h2><div class="card tw"><table><tr><th>When</th><th>Who</th><th>Action</th></tr>${l.map(a => `<tr><td>${new Date(a.at).toLocaleString()}</td><td>${esc(a.byName)} (${a.role})</td><td>${esc(a.action)}</td></tr>`).join("") || "<tr><td>No activity yet.</td></tr>"}</table></div>`;
}

// ---------- Owner tools ----------
const promo = (u, id) => me.role !== "owner" ? "" : u.role === "teacher" ? `<button class="ghost" data-a="${id}">Make admin</button> ` : u.role === "admin" ? `<button class="ghost" data-r="${id}">Remove admin</button> ` : "";
function transferUI(us) {
  const c = Object.entries(us).filter(([id, u]) => id !== me.uid && u.role === "admin" && u.status === "active");
  $("#view").insertAdjacentHTML("beforeend", `<form id="tf" class="card"><h3>Transfer ownership</h3><p>The new owner gets full control and you become an admin. Only an active admin can receive ownership.</p><div class="row"><label>New owner<select id="to">${c.map(([id, u]) => `<option value="${id}">${esc(u.name)} (${esc(u.email)})</option>`).join("")}</select></label><label>Your password<input id="tp" type="password" required autocomplete="current-password"></label><button class="btn sm" ${c.length ? "" : "disabled"}>Transfer</button></div>${c.length ? "" : "<p>Make a teacher an admin first, then you can transfer ownership to them.</p>"}</form>`);
  $("#tf").onsubmit = async e => {
    e.preventDefault(); const to = $("#to").value;
    if (!to || !confirm(`Transfer ownership to ${us[to].name}? You will become an admin and cannot undo this yourself.`)) return;
    try {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(me.email, $("#tp").value));
      await audit("Transferred ownership to " + us[to].email);
      await update(ref(db), { "meta/ownerUid": to, [`users/${to}/role`]: "owner", [`users/${me.uid}/role`]: "admin" });
      toast("Ownership transferred. Sign in again."); await signOut(auth);
    } catch (x) { fail(x); }
  };
}

// ---------- ID cards ----------
const idNo = (u, id) => "ETH-" + (u.role === "student" ? "S" : "T") + "-" + id.slice(-6).toUpperCase();
const idCard = (id, u, cls) => `<div class="id"><div class="id-h"><img src="/icons/favicon.svg" width="26" height="26" alt=""><b>Education Toppers Hub</b></div><div class="id-b"><div class="av">${esc(u.name.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase())}</div><div><h4>${esc(u.name)}</h4><span>${u.role}${cls ? " · " + esc(cls) : ""}</span><small>ID ${idNo(u, id)}</small><small>${esc(u.email)}</small></div></div></div>`;
async function vMyId() {
  const cl = await val("classes") || {};
  $("#view").innerHTML = `<h2>My ID card</h2>${idCard(me.uid, me, cl[me.classId]?.name)}<p class="noprint"><button class="btn sm" onclick="print()">Print or save as PDF</button></p>`;
}
async function vIds() {
  const [us, cl] = [await val("users") || {}, await val("classes") || {}];
  $("#view").innerHTML = `<h2>ID cards</h2><div class="card row noprint"><label>Who<select id="w"><option value="student">Students</option><option value="teacher">Teachers</option></select></label><label>Class (students)<select id="c"><option value="">All classes</option>${classOpts(cl)}</select></label><button class="btn sm" onclick="print()">Print or save as PDF</button></div><div id="cards" class="cards"></div>`;
  const draw = () => { const w = $("#w").value, c = $("#c").value; $("#cards").innerHTML = Object.entries(us).filter(([, u]) => u.role === w && u.status === "active" && (w !== "student" || !c || u.classId === c)).map(([id, u]) => idCard(id, u, cl[u.classId]?.name)).join("") || "<p>No active users match.</p>"; };
  $("#w").onchange = $("#c").onchange = draw; draw();
}

// ---------- Reports (PDF + Excel) ----------
const safe = v => typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v;
async function vReports() {
  const [us, cl, ex] = (await Promise.all([val("users"), val("classes"), val("exams")])).map(x => x || {});
  $("#view").innerHTML = `<h2>Reports</h2><div class="card row noprint"><label>Report<select id="t"><option value="att">Attendance</option><option value="res">Exam results</option></select></label><label>Class<select id="c">${classOpts(cl)}</select></label><label>Month (attendance, optional)<input id="mo" type="month"></label><label>Exam (results)<select id="x">${Object.entries(ex).map(([id, e]) => `<option value="${id}">${esc(e.name)}</option>`).join("")}</select></label><button class="btn sm" id="go">Generate</button></div><div id="out"></div>`;
  $("#go").onclick = async () => {
    const t = $("#t").value, c = $("#c").value, mo = $("#mo").value, x = $("#x").value;
    if (!c || (t === "res" && !x)) return toast("Choose a class" + (t === "res" ? " and an exam." : "."), true);
    try {
      const kids = Object.entries(us).filter(([, u]) => u.role === "student" && u.classId === c).sort((a, b) => a[1].name.localeCompare(b[1].name)), rows = [];
      let head, title;
      if (t === "att") {
        head = ["Student", "ID", "Present", "Absent", "Late", "Half-day", "Attendance %"]; title = `Attendance - ${cl[c].name} - ${mo || "All time"}`;
        for (const [id, u] of kids) { const r = Object.fromEntries(Object.entries(await val("attendance/byStudent/" + id) || {}).filter(([d]) => !mo || d.startsWith(mo))), v = Object.values(r), n = k => v.filter(z => z === k).length; rows.push([u.name, idNo(u, id), n("present"), n("absent"), n("late"), n("half"), v.length ? pct(r) + "%" : "-"]); }
      } else {
        head = ["Student", "ID", "Total", "Out of", "Percentage", "Grade"]; title = `Results - ${cl[c].name} - ${ex[x].name}`;
        for (const [id, u] of kids) { const v = Object.values(await val(`marks/${id}/${x}`) || {}), tt = v.reduce((a, s) => a + s.score, 0), mx = v.reduce((a, s) => a + s.max, 0), p = mx ? Math.round(tt / mx * 100) : 0; rows.push(v.length ? [u.name, idNo(u, id), tt, mx, p + "%", grade(p)] : [u.name, idNo(u, id), "-", "-", "-", "-"]); }
      }
      $("#out").innerHTML = `<div class="card tw"><h3>${esc(title)}</h3><table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("") || "<tr><td>No students in this class.</td></tr>"}</table><p class="noprint"><button class="btn sm" id="xl">Export Excel</button> <button class="btn sm" id="pd">Export PDF</button></p></div>`;
      const fn = title.replace(/[^\w]+/g, "_");
      $("#xl").onclick = () => { if (!window.XLSX) return toast("Excel library failed to load. Check your connection.", true); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...rows.map(r => r.map(safe))]), "Report"); XLSX.writeFile(wb, fn + ".xlsx"); audit("Exported Excel: " + title); };
      $("#pd").onclick = () => { if (!window.jspdf) return toast("PDF library failed to load. Check your connection.", true); const d = new window.jspdf.jsPDF(); d.setFontSize(14); d.text(title, 14, 16); d.autoTable({ head: [head], body: rows, startY: 22 }); d.save(fn + ".pdf"); audit("Exported PDF: " + title); };
    } catch (z) { fail(z); }
  };
}
