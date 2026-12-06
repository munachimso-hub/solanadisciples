export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { walletAddress, txSignature } = req.body || {};
  const apiKey = process.env.HELIUS_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ verified: false, error: "Server RPC key not configured in Vercel" });
  }

  try {
    // 1. Verify Transaction Signature (for Quests & Advertiser Checkout)
    if (txSignature) {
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
      if (!txJson.result || txJson.result.meta?.err) {
        return res.status(200).json({ verified: false, error: "Transaction not found or failed on Solana." });
      }
      return res.status(200).json({ verified: true });
    }

    // 2. Verify Wallet Activity (Fallback)
    if (!walletAddress || typeof walletAddress !== "string" || walletAddress.length < 32 || walletAddress.length > 44) {
      return res.status(400).json({ verified: false, error: "Invalid Solana wallet address" });
    }

    const rpcRes = await fetch(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getSignaturesForAddress",
        params: [walletAddress.trim(), { limit: 5 }]
      })
    });

    const rpcJson = await rpcRes.json();
    const txCount = (rpcJson.result || []).length;
    if (txCount === 0) {
      return res.status(200).json({ verified: false, error: "Wallet has 0 on-chain transactions." });
    }

    return res.status(200).json({ verified: true, txCount });
  } catch (err) {
    return res.status(500).json({ verified: false, error: "Helius verification failed" });
  }
}
