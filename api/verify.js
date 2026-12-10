import crypto from "crypto";

const SUPABASE_URL = "https://rhrdlejusbokjsgiajwe.supabase.co";
const TREASURY_WALLET = "CtwX3zNWdS28RLkDWtDs1Sf9hW4nYo4Jor13T9jzUf99";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const PACKAGES = {
  Starter: { usd: 99, xp: 150 },
  Featured: { usd: 250, xp: 250 },
  "Growth Partner": { usd: 500, xp: 400 }
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58Decode(str) {
  let bytes = [0];
  for (let i = 0; i < str.length; i++) {
    const c = B58.indexOf(str[i]);
    if (c < 0) throw new Error("Invalid base58 character");
    let carry = c;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < str.length && str[i] === "1"; i++) bytes.push(0);
  return Buffer.from(bytes.reverse());
}

function verifyWalletOwnership(walletAddress, message, signatureB64) {
  if (!message || !signatureB64) return false;
  const match = message.match(/IssuedAt:\s*(\d+)/);
  if (!match || Math.abs(Date.now() - Number(match[1])) > 10 * 60 * 1000) return false;
  if (!message.includes(walletAddress) || !message.includes("solanadisciples.vercel.app")) return false;

  const pubRaw = b58Decode(walletAddress);
  if (pubRaw.length !== 32) return false;
  const derPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const keyObj = crypto.createPublicKey({
    key: Buffer.concat([derPrefix, pubRaw]),
    format: "der",
    type: "spki"
  });
  return crypto.verify(null, Buffer.from(message, "utf8"), keyObj, Buffer.from(signatureB64, "base64"));
}

async function sbAdmin(path, method = "GET", body = null, prefer = "return=representation") {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY not configured in Vercel");
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    method,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: prefer
    },
    body: body ? JSON.stringify(body) : null
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `Supabase HTTP ${res.status}`);
  return text ? JSON.parse(text) : null;
}

async function heliusRpc(method, params, apiKey) {
  const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const json = await res.json();
  return json.result;
}

// Compute absolute SOL and SPL token movement for the user's wallet
function getWalletActivity(tx, walletAddress, accountKeys) {
  const signerIdx = accountKeys.findIndex(k => (typeof k === "string" ? k === walletAddress : k.pubkey === walletAddress));
  let solMoved = 0;
  if (signerIdx >= 0 && tx.meta?.preBalances && tx.meta?.postBalances) {
    const lamportDiff = Math.abs((tx.meta.postBalances[signerIdx] || 0) - (tx.meta.preBalances[signerIdx] || 0));
    const fee = tx.meta.fee || 0;
    solMoved = Math.max(0, lamportDiff - fee) / 1e9;
  }

  const preTokens = tx.meta?.preTokenBalances || [];
  const postTokens = tx.meta?.postTokenBalances || [];
  const mintDeltas = {};

  const allIndexes = new Set([...preTokens.map(b => b.accountIndex), ...postTokens.map(b => b.accountIndex)]);
  for (const idx of allIndexes) {
    const pre = preTokens.find(b => b.accountIndex === idx);
    const post = postTokens.find(b => b.accountIndex === idx);
    const owner = post?.owner || pre?.owner;
    const mint = post?.mint || pre?.mint;
    if (owner === walletAddress && mint) {
      const preAmt = Number(pre?.uiTokenAmount?.uiAmount || 0);
      const postAmt = Number(post?.uiTokenAmount?.uiAmount || 0);
      const moved = Math.abs(postAmt - preAmt);
      if (moved > 0) mintDeltas[mint] = (mintDeltas[mint] || 0) + moved;
    }
  }

  const stableMoved = (mintDeltas[USDC_MINT] || 0) + (mintDeltas[USDT_MINT] || 0);
  return { solMoved, stableMoved, mintDeltas };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ verified: false, error: "Method not allowed" });

  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return res.status(500).json({ verified: false, error: "HELIUS_API_KEY missing in Vercel" });

  const { action = "claim_quest", walletAddress, txSignature, authMessage, authSignature, questId, campaign } = req.body || {};

  try {
    if (!walletAddress || walletAddress.length < 32 || walletAddress.length > 44) {
      return res.status(400).json({ verified: false, error: "Invalid Solana wallet address" });
    }
    if (!verifyWalletOwnership(walletAddress, authMessage, authSignature)) {
      return res.status(401).json({ verified: false, error: "Wallet signature expired or invalid. Reconnect wallet." });
    }
    if (!txSignature || txSignature.trim().length < 60) {
      return res.status(400).json({ verified: false, error: "Valid Solana transaction signature required" });
    }

    const tx = await heliusRpc("getTransaction", [txSignature.trim(), { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }], apiKey);
    if (!tx || tx.meta?.err) {
      return res.status(200).json({ verified: false, error: "Transaction not confirmed or failed on Solana Mainnet." });
    }

    const accountKeys = tx.transaction?.message?.accountKeys || [];
    const isSigner = accountKeys.some(k => (typeof k === "string" ? k === walletAddress : k.pubkey === walletAddress && k.signer));
    if (!isSigner) {
      return res.status(200).json({ verified: false, error: "Transaction was not signed by your connected wallet." });
    }

    const maxAgeSec = (action === "create_campaign" ? 60 : 30) * 60;
    if (tx.blockTime && Math.floor(Date.now() / 1000) - tx.blockTime > maxAgeSec) {
      return res.status(200).json({ verified: false, error: "Transaction is too old. Complete a fresh on-chain action." });
    }

    // BRANCH A: QUEST CLAIM
    if (action === "claim_quest") {
      if (!questId) return res.status(400).json({ verified: false, error: "Missing questId" });
      const quests = await sbAdmin(`/quests?id=eq.${Number(questId)}&is_active=eq.true&select=*`);
      const quest = quests?.[0];
      if (!quest) return res.status(404).json({ verified: false, error: "Quest not found or inactive." });

      // 1. Anti-Sybil Wallet History Check
      const minWalletTxs = Number(quest.min_wallet_txs || 0);
      if (minWalletTxs > 0) {
        const sigHistory = await heliusRpc("getSignaturesForAddress", [walletAddress, { limit: minWalletTxs }], apiKey);
        if (!Array.isArray(sigHistory) || sigHistory.length < minWalletTxs) {
          return res.status(200).json({
            verified: false,
            error: `Wallet requires at least ${minWalletTxs} prior on-chain transactions to prevent sybil farming.`
          });
        }
      }

      // 2. Protocol Program ID / Mint Check (Top-Level & Inner CPI)
      if (quest.target_mint_or_program) {
        const keys = accountKeys.map(k => (typeof k === "string" ? k : k.pubkey));
        const innerKeys = (tx.meta?.innerInstructions || []).flatMap(ix =>
          (ix.instructions || []).map(i => i.programId)
        );
        const tokenMints = [
          ...(tx.meta?.preTokenBalances || []).map(b => b.mint),
          ...(tx.meta?.postTokenBalances || []).map(b => b.mint)
        ];
        const target = quest.target_mint_or_program.trim();
        if (!keys.includes(target) && !innerKeys.includes(target) && !tokenMints.includes(target)) {
          return res.status(200).json({ verified: false, error: `Transaction did not interact with ${quest.protocol_name}.` });
        }
      }

      // 3. Minimum Trade / Deposit Amount Check
      const minAmount = Number(quest.min_amount || 0);
      const minAsset = String(quest.min_asset || "ANY").toUpperCase();
      if (minAmount > 0) {
        const { solMoved, stableMoved, mintDeltas } = getWalletActivity(tx, walletAddress, accountKeys);
        let actualAmount = 0;

        if (minAsset === "SOL") {
          actualAmount = solMoved;
        } else if (minAsset === "USDC" || minAsset === "USDT" || minAsset === "STABLE") {
          actualAmount = stableMoved;
        } else if (mintDeltas[quest.min_asset]) {
          actualAmount = mintDeltas[quest.min_asset];
        } else {
          // ANY: count either stablecoin moved or SOL moved
          actualAmount = Math.max(stableMoved, solMoved);
        }

        if (actualAmount < minAmount * 0.98) {
          return res.status(200).json({
            verified: false,
            error: `Minimum ${minAmount} ${minAsset === "ANY" ? "SOL/USDC" : minAsset} required (found ${actualAmount.toFixed(4)}).`
          });
        }
      }

      // 4. Credit User XP & Record Single-Use Proof
      const existingUsers = await sbAdmin(`/users?wallet_address=eq.${walletAddress}&select=total_xp`);
      const currentXp = existingUsers?.[0]?.total_xp || 0;
      await sbAdmin("/users?on_conflict=wallet_address", "POST", { wallet_address: walletAddress, total_xp: currentXp }, "resolution=merge-duplicates");

      await sbAdmin("/submissions", "POST", {
        wallet_address: walletAddress,
        quest_id: Number(quest.id),
        tx_signature: txSignature.trim(),
        status: "verified"
      });

      const newTotalXp = currentXp + Number(quest.xp_value || 100);
      await sbAdmin("/users?on_conflict=wallet_address", "POST", { wallet_address: walletAddress, total_xp: newTotalXp }, "resolution=merge-duplicates");
      await sbAdmin(`/quests?id=eq.${quest.id}`, "PATCH", { completions_count: (quest.completions_count || 0) + 1 });

      return res.status(200).json({ verified: true, xpAwarded: Number(quest.xp_value || 100), newTotalXp });
    }

    // BRANCH B: ADVERTISER CAMPAIGN CHECKOUT
    if (action === "create_campaign") {
      const pkg = PACKAGES[campaign?.packageTier];
      if (!pkg) return res.status(400).json({ verified: false, error: "Invalid campaign package." });

      const preBalances = tx.meta?.preTokenBalances || [];
      const postBalances = tx.meta?.postTokenBalances || [];
      let usdcReceived = 0;

      for (const post of postBalances) {
        if (post.mint === USDC_MINT && post.owner === TREASURY_WALLET) {
          const pre = preBalances.find(p => p.accountIndex === post.accountIndex);
          const preAmt = Number(pre?.uiTokenAmount?.uiAmount || 0);
          const postAmt = Number(post.uiTokenAmount?.uiAmount || 0);
          if (postAmt > preAmt) usdcReceived += postAmt - preAmt;
        }
      }

      if (usdcReceived < pkg.usd - 0.5) {
        return res.status(200).json({
          verified: false,
          error: `Expected $${pkg.usd} USDC sent to treasury wallet, found $${usdcReceived.toFixed(2)} USDC.`
        });
      }

      await sbAdmin("/advertiser_orders", "POST", {
        advertiser_wallet: walletAddress,
        protocol_name: String(campaign.protocolName || "").trim(),
        quest_title: String(campaign.questTitle || "").trim(),
        category: campaign.category || "Sponsored",
        target_url: String(campaign.targetUrl || "").trim(),
        reward_text: String(campaign.rewardText || "").trim(),
        package_tier: campaign.packageTier,
        amount_usdc: pkg.usd,
        tx_signature: txSignature.trim(),
        status: "active"
      });

      await sbAdmin("/quests", "POST", {
        protocol_name: String(campaign.protocolName || "").trim(),
        title: String(campaign.questTitle || "").trim(),
        category: campaign.category || "Sponsored",
        reward_text: String(campaign.rewardText || "").trim(),
        xp_value: pkg.xp,
        affiliate_url: String(campaign.targetUrl || "").trim(),
        target_mint_or_program: campaign.programId ? String(campaign.programId).trim() : null,
        min_amount: Number(campaign.minAmount || 0),
        min_asset: campaign.minAsset || "ANY",
        min_wallet_txs: 3,
        verification_type: "tx_count",
        is_sponsored_b2b: true,
        is_active: true,
        advertiser_wallet: walletAddress,
        tx_signature: txSignature.trim()
      });

      return res.status(200).json({ verified: true });
    }

    return res.status(400).json({ verified: false, error: "Unknown action" });
  } catch (err) {
    const msg = err.message || "Verification error";
    if (msg.includes("submissions_tx_signature_unique") || msg.includes("advertiser_orders_tx_signature_key")) {
      return res.status(200).json({ verified: false, error: "This transaction signature has already been used." });
    }
    if (msg.includes("submissions_wallet_quest_unique")) {
      return res.status(200).json({ verified: false, error: "You have already claimed this quest." });
    }
    return res.status(500).json({ verified: false, error: msg });
  }
      }
                            
