const SB_URL = "https://rhrdlejusbokjsgiajwe.supabase.co/rest/v1";
const SB_KEY = "sb_publishable_CCa--9lgsbmPvggQ2VpofA_kZ0ahl2U";
const TREASURY = "CtwX3zNWdS28RLkDWtDs1Sf9hW4nYo4Jor13T9jzUf99";
const HEADERS = { "apikey": SB_KEY, "Authorization": "Bearer " + SB_KEY, "Content-Type": "application/json" };

let wallet = localStorage.getItem("sd_wallet") || "";
let started = JSON.parse(localStorage.getItem("sd_started_quests") || "{}");
let doneIds = new Set(), quests = [], cat = "ALL";
const el = id => document.getElementById(id);

async function sbGet(path) {
  const r = await fetch(SB_URL + path, { headers: HEADERS });
  if (!r.ok) throw new Error("HTTP " + r.status + ": " + await r.text());
  return r.json();
}
async function sbPost(path, body, prefer = "return=minimal") {
  const r = await fetch(SB_URL + path, { method: "POST", headers: { ...HEADERS, "Prefer": prefer }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text());
}
async function sbPatch(path, body) {
  await fetch(SB_URL + path, { method: "PATCH", headers: HEADERS, body: JSON.stringify(body) }).catch(() => {});
}

el("openAdvBtn").onclick = () => el("advModal").classList.remove("hidden");
el("closeAdvBtn").onclick = () => el("advModal").classList.add("hidden");
el("copyBtn").onclick = () => { navigator.clipboard.writeText(TREASURY); alert("Treasury copied!"); };
el("pkgSel").onchange = e => el("amtTxt").textContent = "$" + e.target.value.split("|")[1] + " USDC";
el("histBtn").onclick = () => el("histList").classList.toggle("hidden");

el("tabLaunch").onclick = () => { el("advForm").classList.remove("hidden"); el("advAnalytics").classList.add("hidden"); };
el("tabStats").onclick = async () => {
  el("advForm").classList.add("hidden");
  el("advAnalytics").classList.remove("hidden");
  if (!wallet) return el("advAnalytics").innerHTML = "<p class='text-zinc-500 text-center py-4'>Connect wallet first.</p>";
  try {
    const data = await sbGet(`/quests?advertiser_wallet=eq.${wallet}&select=*`);
    el("advAnalytics").innerHTML = (!data || !data.length)
      ? "<p class='text-zinc-500 text-center py-4'>No campaigns launched yet.</p>"
      : data.map(q => `<div class='bg-zinc-950 border border-zinc-800 p-3 rounded-xl'><div class='font-bold text-white'>${q.protocol_name}</div><div class='text-zinc-400'>${q.title}</div><div class='text-emerald-400 mt-1'>Clicks: ${q.clicks_count||0} • Verified: ${q.completions_count||0}</div></div>`).join("");
  } catch (e) { el("advAnalytics").innerHTML = "<p class='text-red-400 text-center py-4'>Error loading analytics.</p>"; }
};

document.querySelectorAll(".cat-btn").forEach(b => b.onclick = () => {
  cat = b.dataset.cat;
  document.querySelectorAll(".cat-btn").forEach(x => x.className = "cat-btn px-3 py-1 rounded-lg bg-zinc-900 text-zinc-400");
  b.className = "cat-btn px-3 py-1 rounded-lg font-semibold sol-grad text-black";
  renderQuests();
});

el("walletBtn").onclick = async () => {
  if (window.solana?.isPhantom) {
    const r = await window.solana.connect();
    wallet = r.publicKey.toString();
  } else {
    const inp = prompt("Enter your Solana wallet address:");
    if (!inp || inp.trim().length < 32) return alert("Invalid Solana address.");
    wallet = inp.trim();
  }
  localStorage.setItem("sd_wallet", wallet);
  await refreshUser();
  renderQuests();
};

el("advForm").onsubmit = async e => {
  e.preventDefault();
  if (!wallet) return alert("Connect wallet first.");
  el("pubBtn").disabled = true; el("pubBtn").textContent = "Verifying TX...";
  try {
    const [tier, amt, xp] = el("pkgSel").value.split("|");
    const tx = el("advTx").value.trim();
    const vr = await fetch("/api/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ txSignature: tx }) });
    const vj = await vr.json();
    if (!vj.verified) throw new Error(vj.error || "TX not verified.");

    await sbPost("/advertiser_orders", {
      advertiser_wallet: wallet, protocol_name: el("advName").value.trim(), quest_title: el("advTitle").value.trim(),
      category: "Sponsored", target_url: el("advUrl").value.trim(), reward_text: el("advReward").value.trim(),
      package_tier: tier, amount_usdc: Number(amt), tx_signature: tx
    });
    await sbPost("/quests", {
      protocol_name: el("advName").value.trim(), title: el("advTitle").value.trim(), category: "Sponsored",
      reward_text: el("advReward").value.trim(), xp_value: Number(xp), affiliate_url: el("advUrl").value.trim(),
      verification_type: "tx_count", is_sponsored_b2b: true, is_active: true, advertiser_wallet: wallet, tx_signature: tx
    });
    alert("Campaign verified and LIVE!");
    el("advForm").reset();
    await loadAll();
  } catch (err) { alert(err.message); }
  el("pubBtn").disabled = false; el("pubBtn").textContent = "Verify On-Chain & Publish Now ⚡";
};

async function refreshUser() {
  if (!wallet) return;
  el("walletBtn").textContent = wallet.slice(0,4) + "..." + wallet.slice(-4);
  el("userBar").classList.remove("hidden");
  el("addrTxt").textContent = wallet.slice(0,6) + "..." + wallet.slice(-6);

  const u = await sbGet(`/users?wallet_address=eq.${wallet}&select=total_xp`);
  const xp = (u && u[0]) ? u[0].total_xp : 0;
  el("xpTxt").textContent = xp + " XP";
  el("rankBadge").textContent = xp >= 1000 ? "High Disciple" : xp >= 500 ? "Acolyte" : "Initiate";
  el("xpBar").style.width = Math.min(100, Math.round((xp / 500) * 100)) + "%";

  const s = await sbGet(`/submissions?wallet_address=eq.${wallet}&select=quest_id,created_at`);
  doneIds = new Set((s || []).map(x => Number(x.quest_id)));
  el("qCount").textContent = doneIds.size;
  el("histList").innerHTML = (s && s.length)
    ? s.map(x => `<div>✓ Quest #${x.quest_id} verified</div>`).join("")
    : "<div class='text-zinc-500'>No verified quests yet.</div>";
}

function renderQuests() {
  const list = cat === "ALL" ? quests : quests.filter(q => q.category === cat);
  if (!list.length) { el("questsBox").innerHTML = "<div class='card rounded-xl p-6 text-center text-xs text-zinc-400 md:col-span-2'>No quests in this category.</div>"; return; }
  el("questsBox").innerHTML = "";
  list.forEach(q => {
    const id = Number(q.id), done = doneIds.has(id), st = started[id] > 0;
    const card = document.createElement("div");
    card.className = "card rounded-2xl p-5 flex flex-col justify-between space-y-4";
    card.innerHTML = `<div><div class="flex justify-between text-xs"><span class="font-bold text-emerald-400 uppercase">${q.protocol_name}</span><span class="px-2 py-0.5 rounded-full bg-purple-950 text-purple-300 text-[10px]">${q.category}</span></div><h3 class="font-bold text-base mt-2">${q.title}</h3><p class="text-xs text-zinc-400 mt-1">Reward: <span class="text-emerald-400 font-semibold">${q.reward_text}</span></p></div>`;
    const row = document.createElement("div");
    row.className = "grid grid-cols-2 gap-2.5 pt-2 border-t border-zinc-800";

    const b1 = document.createElement("button");
    b1.className = "py-2.5 rounded-xl sol-grad text-black font-bold text-xs";
    b1.textContent = "Start Quest ↗";
    b1.onclick = () => {
      if (!wallet) return alert("Connect wallet first.");
      started[id] = Date.now();
      localStorage.setItem("sd_started_quests", JSON.stringify(started));
      window.open(q.affiliate_url, "_blank");
      renderQuests();
      sbPatch(`/quests?id=eq.${id}`, { clicks_count: (q.clicks_count||0) + 1 });
    };

    const b2 = document.createElement("button");
    if (done) {
      b2.disabled = true;
      b2.className = "py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-400 text-xs font-bold";
      b2.textContent = `✓ Verified (+${q.xp_value} XP)`;
    } else if (!st) {
      b2.className = "py-2.5 rounded-xl bg-zinc-900 text-zinc-500 text-xs font-semibold";
      b2.textContent = "🔒 Start First";
      b2.onclick = () => alert("Tap Start Quest first!");
    } else {
      b2.className = "py-2.5 rounded-xl bg-zinc-800 border border-emerald-500/40 text-emerald-300 text-xs font-bold";
      b2.textContent = `Verify (+${q.xp_value} XP)`;
      b2.onclick = async () => {
        const wait = 10 - Math.floor((Date.now() - started[id]) / 1000);
        if (wait > 0) return alert(`Wait ${wait}s after launching partner link.`);
        b2.disabled = true; b2.textContent = "Checking...";
        try {
          const vr = await fetch("/api/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ walletAddress: wallet }) });
          const vj = await vr.json();
          if (!vj.verified) throw new Error(vj.error || "Helius check failed.");
          await sbPost("/submissions", { wallet_address: wallet, quest_id: id, status: "verified" });
          const u = await sbGet(`/users?wallet_address=eq.${wallet}&select=total_xp`);
          const nxt = ((u && u[0]) ? u[0].total_xp : 0) + Number(q.xp_value);
          await sbPost("/users?on_conflict=wallet_address", { wallet_address: wallet, total_xp: nxt }, "resolution=merge-duplicates");
          await sbPatch(`/quests?id=eq.${id}`, { completions_count: (q.completions_count||0) + 1 });
          alert(`Verified! +${q.xp_value} XP added.`);
          await loadAll();
        } catch (err) { alert(err.message); b2.disabled = false; b2.textContent = `Verify (+${q.xp_value} XP)`; }
      };
    }
    row.append(b1, b2);
    card.append(row);
    el("questsBox").append(card);
  });
}

async function loadAll() {
  try {
    quests = await sbGet("/quests?is_active=eq.true&order=id.asc");
    el("statQuests").textContent = quests.length;

    const subs = await sbGet("/submissions?select=id");
    const users = await sbGet("/users?select=wallet_address,total_xp&order=total_xp.desc&limit=10");
    el("statComps").textContent = subs.length;
    el("statWallets").textContent = users.length;

    await refreshUser();
    renderQuests();

    el("lbBody").innerHTML = !users.length
      ? "<tr><td colspan='3' class='py-6 text-center text-zinc-500'>No Disciples yet.</td></tr>"
      : users.map((r, i) => `<tr><td class='py-3 px-4 font-bold text-purple-300'>#${i+1}</td><td class='py-3 px-4 font-mono'>${r.wallet_address.slice(0,4)}...${r.wallet_address.slice(-4)}</td><td class='py-3 px-4 text-right font-bold text-emerald-400'>${r.total_xp} XP</td></tr>`).join("");
  } catch (err) {
    el("questsBox").innerHTML = `<div class='card p-4 text-red-400 text-xs md:col-span-2'>Load Error: ${err.message}</div>`;
  }
}

fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana,jupiter-exchange-solana&vs_currencies=usd")
  .then(r => r.json()).then(d => {
    if (d.solana) el("solTicker").textContent = "SOL $" + d.solana.usd;
    if (d["jupiter-exchange-solana"]) el("jupTicker").textContent = "JUP $" + d["jupiter-exchange-solana"].usd.toFixed(3);
  }).catch(() => {});

loadAll();
