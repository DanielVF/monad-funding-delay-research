import { parseEther } from "viem";

export const config = {
  rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
  fundedPrivateKey: process.env.FUNDED_PRIVATE_KEY as `0x${string}` | undefined,
  fundAmount: parseEther("0.01"),
  spendAmount: parseEther("0.000001"),
  iterations: 200,
  minDelay: 1200,
  maxDelay: 2400,
};
