const SB_URL = "https://rhrdlejusbokjsgiajwe.supabase.co/rest/v1";
const SB_KEY = "sb_publishable_CCa--9lgsbmPvggQ2VpofA_kZ0ahl2U";
const TREASURY = "CtwX3zNWdS28RLkDWtDs1Sf9hW4nYo4Jor13T9jzUf99";
const HEADERS = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };

let auth = JSON.parse(localStorage.getItem("sd_auth") || "null");
if (auth && Date.now() - auth.issuedAt > 9 * 60 * 1000) {
  auth = null;
  localStorage.removeItem("sd_auth");
}
let started = JSON.parse(localStorage.getItem("sd_started_quests") || "{}");
let doneIds = new Set(), quests = [], cat = "ALL", activeVerifyQuest = null;
const el = id => document.getElementById(id);

function notify(msg, isErr = false) {
  let t = el("sdToast");
  if (!t) {
    t = document.createElement("div");
    t.id = "sdToast";
    document.body.appendChild(t);
  }
  t.className = `fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl text-xs font-semibold shadow-2xl border max-w-sm w-[92%] text-center transition ${
    isErr ? "bg-red-950/95 border-red-500/50 text-red-200" : "bg-zinc-900/95 border-emerald-500/50 text-emerald-300"
  }`;
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add("hidden"), 4500);
}

function extractTxHash(raw) {
  const clean = raw.trim();
  const match = clean.match(/([1-9A-HJ-NP-Za-km-z]{64,95})/);
  return match ? match[1] : clean;
}

async function sbGet(path) {
  const r = await fetch(SB_URL + path, { headers: HEADERS });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function connectAndSignWallet() {
  const provider = window.solana || window.solflare;
  if (!provider) {
    return notify("Open SolanaDisciples inside Phantom or Solflare dApp browser to sign in.", true);
  }
  try {
    const resp = await provider.connect();
    const walletAddress = (resp?.publicKey || provider.publicKey).toString();
    const issuedAt = Date.now();
    const message = `SolanaDisciples Auth\nDomain: solanadisciples.vercel.app\nWallet: ${walletAddress}\nIssuedAt: ${issuedAt}`;
    const encoded = new TextEncoder().encode(message);
    const signed = await provider.signMessage(encoded, "utf8");
    const sigBytes = signed.signature || signed;
    const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(sigBytes)));

    auth = { walletAddress, message, signatureB64, issuedAt };
    localStorage.setItem("sd_auth", JSON.stringify(auth));
    notify("Wallet verified via Ed25519 signature!");
    await refreshUser();
    renderQuests();
  } catch (err) {
    notify("Wallet signature cancelled or rejected.", true);
  }
}

const vModal = document.createElement("div");
vModal.id = "verifyModal";
vModal.className = "hidden fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4";
vModal.innerHTML = `
  <div class="card rounded-2xl max-w-md w-full p-5 space-y-4 relative border-emerald-500/30 text-xs">
    <button id="closeVerifyBtn" class="absolute top-4 right-4 text-zinc-400 hover:text-white text-lg">✕</button>
    <div class="space-y-1">
      <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Server-Verified On-Chain Proof</span>
      <h3 id="vQuestTitle" class="text-base font-extrabold text-white">Verify Quest</h3>
      <p class="text-zinc-400">Paste your Solana Transaction Signature or Solscan TX link from completing this quest.</p>
    </div>
    <form id="verifyTxForm" class="space-y-3">
      <input id="vTxInput" required placeholder="Paste TX signature or https://solscan.io/tx/..." class="w-full bg-zinc-950 border border-zinc-700 focus:border-emerald-400 outline-none rounded-xl p-3 text-white font-mono text-[11px]" />
      <button type="submit" id="vSubmitBtn" class="w-full py-3 rounded-xl sol-grad text-black font-extrabold text-xs shadow-lg">
        Confirm On-Chain & Claim XP ⚡
      </button>
    </form>
  </div>
`;
document.body.appendChild(vModal);

el("closeVerifyBtn").onclick = () => vModal.classList.add("hidden");
el("openAdvBtn").onclick = () => el("advModal").classList.remove("hidden");
el("closeAdvBtn").onclick = () => el("advModal").classList.add("hidden");
el("copyBtn").onclick = () => { navigator.clipboard.writeText(TREASURY); notify("Treasury wallet copied!"); };
el("pkgSel").onchange = e => el("amtTxt").textContent = "$" + e.target.value.split("|")[1] + " USDC";
el("histBtn").onclick = () => el("histList").classList.toggle("hidden");
el("walletBtn").onclick = connectAndSignWallet;

el("tabLaunch").onclick = () => { el("advForm").classList.remove("hidden"); el("advAnalytics").classList.add("hidden"); };
el("tabStats").onclick = async () => {
  el("advForm").classList.add("hidden");
  el("advAnalytics").classList.remove("hidden");
  if (!auth) return el("advAnalytics").innerHTML = "<p class='text-zinc-500 text-center py-4'>Connect & sign with wallet first.</p>";
  try {
    const data = await sbGet(`/quests?advertiser_wallet=eq.${auth.walletAddress}&select=*`);
    el("advAnalytics").innerHTML = (!data || !data.length)
      ? "<p class='text-zinc-500 text-center py-4'>No campaigns launched yet.</p>"
      : data.map(q => `<div class='bg-zinc-950 border border-zinc-800 p-3 rounded-xl'><div class='font-bold text-white'>${q.protocol_name}</div><div class='text-zinc-400'>${q.title}</div><div class='text-emerald-400 mt-1'>Verified Completions: ${q.completions_count || 0}</div></div>`).join("");
  } catch (e) { el("advAnalytics").innerHTML = "<p class='text-red-400 text-center py-4'>Error loading analytics.</p>"; }
};

document.querySelectorAll(".cat-btn").forEach(b => b.onclick = () => {
  cat = b.dataset.cat;
  document.querySelectorAll(".cat-btn").forEach(x => x.className = "cat-btn px-3 py-1 rounded-lg bg-zinc-900 text-zinc-400");
  b.className = "cat-btn px-3 py-1 rounded-lg font-semibold sol-grad text-black";
  renderQuests();
});

el("verifyTxForm").onsubmit = async e => {
  e.preventDefault();
  if (!activeVerifyQuest) return;
  if (!auth) return connectAndSignWallet();

  const txSig = extractTxHash(el("vTxInput").value);
  if (txSig.length < 60) return notify("Paste a valid Solana TX signature or Solscan link.", true);

  const btn = el("vSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Verifying on Helius...";

  try {
    const vr = await fetch("/api/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "claim_quest",
        questId: Number(activeVerifyQuest.id),
        walletAddress: auth.walletAddress,
        authMessage: auth.message,
        authSignature: auth.signatureB64,
        txSignature: txSig
      })
    });
    const vj = await vr.json();
    if (!vj.verified) throw new Error(vj.error || "Verification failed.");

    vModal.classList.add("hidden");
    el("verifyTxForm").reset();
    notify(`Verified! +${vj.xpAwarded} XP credited.`);
    await loadAll();
  } catch (err) {
    notify(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Confirm On-Chain & Claim XP ⚡";
  }
};

el("advForm").onsubmit = async e => {
  e.preventDefault();
  if (!auth) return connectAndSignWallet();
  el("pubBtn").disabled = true;
  el("pubBtn").textContent = "Verifying USDC Payment...";

  try {
    const [tier] = el("pkgSel").value.split("|");
    const tx = extractTxHash(el("advTx").value);
    const vr = await fetch("/api/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_campaign",
        walletAddress: auth.walletAddress,
        authMessage: auth.message,
        authSignature: auth.signatureB64,
        txSignature: tx,
        campaign: {
          packageTier: tier,
          protocolName: el("advName").value.trim(),
          questTitle: el("advTitle").value.trim(),
          targetUrl: el("advUrl").value.trim(),
          rewardText: el("advReward").value.trim(),
          programId: el("advProgram").value.trim()
        }
      })
    });
    const vj = await vr.json();
    if (!vj.verified) throw new Error(vj.error || "USDC payment not verified.");

    notify("USDC payment verified! Campaign is LIVE.");
    el("advForm").reset();
    el("advModal").classList.add("hidden");
    await loadAll();
  } catch (err) {
    notify(err.message, true);
  } finally {
    el("pubBtn").disabled = false;
    el("pubBtn").textContent = "Verify USDC Payment & Publish ⚡";
  }
};

async function refreshUser() {
  if (!auth) return;
  const w = auth.walletAddress;
  el("walletBtn").textContent = w.slice(0, 4) + "..." + w.slice(-4);
  el("userBar").classList.remove("hidden");
  el("addrTxt").textContent = w.slice(0, 6) + "..." + w.slice(-6);

  const [uRes, sRes] = await Promise.allSettled([
    sbGet(`/users?wallet_address=eq.${w}&select=total_xp`),
    sbGet(`/submissions?wallet_address=eq.${w}&select=quest_id,created_at`)
  ]);

  const xp = uRes.status === "fulfilled" && uRes.value?.[0] ? uRes.value[0].total_xp : 0;
  el("xpTxt").textContent = xp + " XP";
  el("rankBadge").textContent = xp >= 1000 ? "High Disciple" : xp >= 500 ? "Acolyte" : "Initiate";
  el("xpBar").style.width = Math.min(100, Math.round((xp / 500) * 100)) + "%";

  const subs = sRes.status === "fulfilled" ? sRes.value || [] : [];
  doneIds = new Set(subs.map(x => Number(x.quest_id)));
  el("qCount").textContent = doneIds.size;
  el("histList").innerHTML = subs.length
    ? subs.map(x => `<div>✓ Quest #${x.quest_id} verified</div>`).join("")
    : "<div class='text-zinc-500'>No verified quests yet.</div>";
}

function renderQuests() {
  const list = cat === "ALL" ? quests : quests.filter(q => q.category === cat);
  if (!list.length) {
    el("questsBox").innerHTML = "<div class='card rounded-xl p-6 text-center text-xs text-zinc-400 md:col-span-2'>No quests in this category.</div>";
    return;
  }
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
      if (!auth) return connectAndSignWallet();
      started[id] = Date.now();
      localStorage.setItem("sd_started_quests", JSON.stringify(started));
      window.open(q.affiliate_url, "_blank");
      renderQuests();
    };

    const b2 = document.createElement("button");
    if (done) {
      b2.disabled = true;
      b2.className = "py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-400 text-xs font-bold";
      b2.textContent = `✓ Verified (+${q.xp_value} XP)`;
    } else if (!st) {
      b2.className = "py-2.5 rounded-xl bg-zinc-900 text-zinc-500 text-xs font-semibold";
      b2.textContent = "🔒 Start First";
      b2.onclick = () => notify("Tap 'Start Quest ↗' first to open the protocol!", true);
    } else {
      b2.className = "py-2.5 rounded-xl bg-zinc-800 border border-emerald-500/40 text-emerald-300 text-xs font-bold";
      b2.textContent = `Verify (+${q.xp_value} XP)`;
      b2.onclick = () => {
        if (!auth) return connectAndSignWallet();
        activeVerifyQuest = q;
        el("vQuestTitle").textContent = `${q.protocol_name} (+${q.xp_value} XP)`;
        el("vTxInput").value = "";
        vModal.classList.remove("hidden");
      };
    }
    row.append(b1, b2);
    card.append(row);
    el("questsBox").append(card);
  });
}

async function loadMarketPulse() {
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana,jupiter-exchange-solana,bonk&vs_currencies=usd");
    const d = await r.json();
    if (d.solana) el("solPriceTicker").textContent = `SOL: $${d.solana.usd}`;
    if (d["jupiter-exchange-solana"]) el("jupPriceTicker").textContent = `JUP: $${d["jupiter-exchange-solana"].usd.toFixed(3)}`;
    if (d.bonk) el("bonkPriceTicker").textContent = `BONK: $${d.bonk.usd.toFixed(6)}`;
  } catch (e) {
    el("solPriceTicker").textContent = "SOL Mainnet";
    el("jupPriceTicker").textContent = "JUP Live";
    el("bonkPriceTicker").textContent = "BONK Live";
  }
}

async function loadAll() {
  loadMarketPulse();
  const [qRes, sRes, uRes] = await Promise.allSettled([
    sbGet("/quests?is_active=eq.true&order=id.asc"),
    sbGet("/submissions?select=wallet_address"),
    sbGet("/users?select=wallet_address,total_xp&order=total_xp.desc&limit=10")
  ]);

  if (qRes.status === "fulfilled") {
    quests = qRes.value || [];
    el("statQuests").textContent = quests.length;
    await refreshUser();
    renderQuests();
  } else {
    el("questsBox").innerHTML = `<div class='card p-4 text-red-400 text-xs md:col-span-2'>Campaigns unavailable: ${qRes.reason?.message || "Network error"}</div>`;
  }

  el("statComps").textContent = sRes.status === "fulfilled" ? (sRes.value || []).length : "0";

  if (uRes.status === "fulfilled") {
    const users = uRes.value || [];
    el("statWallets").textContent = users.length;
    el("lbBody").innerHTML = !users.length
      ? "<tr><td colspan='3' class='py-6 text-center text-zinc-500'>No Disciples yet.</td></tr>"
      : users.map((r, i) => `<tr><td class='py-3 px-4 font-bold text-purple-300'>#${i + 1}</td><td class='py-3 px-4 font-mono'>${r.wallet_address.slice(0, 4)}...${r.wallet_address.slice(-4)}</td><td class='py-3 px-4 text-right font-bold text-emerald-400'>${r.total_xp} XP</td></tr>`).join("");
  } else {
    el("statWallets").textContent = "0";
    el("lbBody").innerHTML = "<tr><td colspan='3' class='py-6 text-center text-zinc-500'>Leaderboard unavailable.</td></tr>";
  }
}

loadAll();
