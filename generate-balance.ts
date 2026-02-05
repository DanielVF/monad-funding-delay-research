import {
  createPublicClient,
  http,
  createWalletClient,
  parseGwei,
  type Hash,
  type TransactionSerializedEIP1559,
} from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { appendFileSync, existsSync, writeFileSync } from "fs";
import { config } from "./config";

if (!config.fundedPrivateKey) {
  console.error("Error: FUNDED_PRIVATE_KEY environment variable is required");
  process.exit(1);
}

const CSV_PATH = "./balance-results.csv";
const CSV_HEADER =
  "iteration,tx_hash,time_to_balance_ms,final_balance,error_message,timestamp\n";

const publicClient = createPublicClient({
  transport: http(config.rpcUrl),
});

const fundedAccount = privateKeyToAccount(config.fundedPrivateKey);
const fundedWalletClient = createWalletClient({
  account: fundedAccount,
  transport: http(config.rpcUrl),
});

let chainId: number;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeCSV(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

async function runIteration(iteration: number): Promise<void> {
  const timestamp = new Date().toISOString();

  // Generate new wallet
  const newPrivateKey = generatePrivateKey();
  const newAccount = privateKeyToAccount(newPrivateKey);

  let txHash: Hash = "0x";
  let timeToBalance: number | null = null;
  let finalBalance: bigint = 0n;
  let errorMessage = "";

  try {
    // Get current nonce for funded wallet
    const fundedNonce = await publicClient.getTransactionCount({
      address: fundedAccount.address,
    });

    // Get current gas price
    const gasPrice = await publicClient.getGasPrice();
    const maxFeePerGas = gasPrice * 2n;
    const maxPriorityFeePerGas = parseGwei("1");

    // Pre-sign funding transaction
    const txRequest = {
      to: newAccount.address,
      value: config.fundAmount,
      nonce: fundedNonce,
      gas: 21000n,
      maxFeePerGas,
      maxPriorityFeePerGas,
      chainId,
    };
    const signedTx = await fundedAccount.signTransaction(txRequest);

    // Record start time and send transaction
    const startTime = performance.now();

    txHash = await publicClient.sendRawTransaction({
      serializedTransaction: signedTx as TransactionSerializedEIP1559,
    });
    console.log(`[${iteration}] TX sent: ${txHash}`);

    // Poll for non-zero balance
    const maxWaitMs = 30000; // 30 second timeout
    const pollIntervalMs = 10; // Poll every 10ms

    while (performance.now() - startTime < maxWaitMs) {
      const balance = await publicClient.getBalance({
        address: newAccount.address,
      });

      if (balance > 0n) {
        timeToBalance = performance.now() - startTime;
        finalBalance = balance;
        console.log(
          `[${iteration}] Balance visible after ${timeToBalance.toFixed(2)}ms: ${balance} wei`
        );
        break;
      }

      await sleep(pollIntervalMs);
    }

    if (timeToBalance === null) {
      errorMessage = "Timeout: balance not visible after 30s";
      console.log(`[${iteration}] ${errorMessage}`);
    }

    // Wait for TX to be mined to not leave pending TXs
    await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 60_000,
    });
  } catch (err) {
    const error = err as Error;
    errorMessage = error.message || String(err);
    console.error(`[${iteration}] Error: ${errorMessage}`);
  }

  // Append result to CSV
  const row = [
    iteration,
    txHash,
    timeToBalance !== null ? timeToBalance.toFixed(2) : "",
    finalBalance.toString(),
    escapeCSV(errorMessage),
    timestamp,
  ].join(",");

  appendFileSync(CSV_PATH, row + "\n");
  console.log(
    `[${iteration}] Completed - time to balance: ${timeToBalance !== null ? timeToBalance.toFixed(2) + "ms" : "N/A"}`
  );
}

async function main() {
  // Fetch chain ID from RPC
  chainId = await publicClient.getChainId();

  console.log("Monad Blockchain Balance Visibility Test");
  console.log("========================================");
  console.log(`Chain ID: ${chainId}`);
  console.log(`RPC URL: ${config.rpcUrl}`);
  console.log(`Funded wallet: ${fundedAccount.address}`);
  console.log(`Fund amount: ${config.fundAmount} wei`);
  console.log(`Iterations: ${config.iterations}`);
  console.log("");

  // Check funded wallet balance
  const balance = await publicClient.getBalance({
    address: fundedAccount.address,
  });
  console.log(`Funded wallet balance: ${balance} wei`);

  const requiredBalance = config.fundAmount * BigInt(config.iterations);
  if (balance < requiredBalance) {
    console.error(
      `Warning: Balance may be insufficient. Need ~${requiredBalance} wei for ${config.iterations} iterations`
    );
  }

  // Initialize CSV file
  if (!existsSync(CSV_PATH)) {
    writeFileSync(CSV_PATH, CSV_HEADER);
  }

  console.log("\nStarting test iterations...\n");

  for (let i = 1; i <= config.iterations; i++) {
    await runIteration(i);
    // Small delay between iterations to avoid rate limiting
    await sleep(100);
  }

  console.log("\nTest complete! Results saved to balance-results.csv");
  console.log("Run 'bun run analyze-balance' to view statistics");
}

main().catch(console.error);
