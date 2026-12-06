export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { walletAddress } = req.body || {};
  if (!walletAddress || typeof walletAddress !== "string" || walletAddress.length < 32 || walletAddress.length > 44) {
    return res.status(400).json({ error: "Invalid Solana wallet address" });
  }

  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Server RPC key not configured" });
  }

  try {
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
    if (rpcJson.error) {
      return res.status(400).json({ verified: false, error: "Invalid Solana address" });
    }

    const txCount = (rpcJson.result || []).length;
    if (txCount === 0) {
      return res.status(200).json({
        verified: false,
        error: "Wallet has 0 on-chain Solana transactions."
      });
    }

    return res.status(200).json({ verified: true, txCount });
  } catch (err) {
    return res.status(500).json({ verified: false, error: "Helius RPC check failed" });
  }
}
