export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { walletAddress, txSignature, requiredProgramId, maxAgeMinutes = 30 } = req.body || {};
  const apiKey = process.env.HELIUS_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ verified: false, error: "Server RPC key not configured" });
  }

  if (!txSignature) {
    return res.status(400).json({ verified: false, error: "Transaction signature required" });
  }

  try {
    const txRes = await fetch(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [txSignature.trim(), { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]
      })
    });

    const txJson = await txRes.json();
    const tx = txJson.result;

    if (!tx || tx.meta?.err) {
      return res.status(200).json({ verified: false, error: "Transaction not found or failed on Solana." });
    }

    // 1. Check Signer Match (blocks pasting someone else's Solscan link)
    if (walletAddress) {
      const accountKeys = tx.transaction?.message?.accountKeys || [];
      const isSigner = accountKeys.some(
        k => (typeof k === "string" ? k === walletAddress : k.pubkey === walletAddress && k.signer)
      );
      if (!isSigner) {
        return res.status(200).json({ verified: false, error: "This transaction was not signed by your connected wallet." });
      }
    }

    // 2. Check Freshness (blocks reusing old wallet history)
    if (tx.blockTime && maxAgeMinutes) {
      const ageSeconds = Math.floor(Date.now() / 1000) - tx.blockTime;
      if (ageSeconds > maxAgeMinutes * 60) {
        return res.status(200).json({ verified: false, error: `Transaction is older than ${maxAgeMinutes} minutes. Complete a fresh action.` });
      }
    }

    // 3. Check Protocol Program ID (when configured on a B2B quest)
    if (requiredProgramId) {
      const keys = (tx.transaction?.message?.accountKeys || []).map(k => (typeof k === "string" ? k : k.pubkey));
      if (!keys.includes(requiredProgramId)) {
        return res.status(200).json({ verified: false, error: "Transaction did not interact with the required Solana protocol." });
      }
    }

    return res.status(200).json({ verified: true });
  } catch (err) {
    return res.status(500).json({ verified: false, error: "Helius verification failed" });
  }
        }
