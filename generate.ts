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

const CSV_PATH = "./results.csv";
const CSV_HEADER =
  "iteration,delay_ms,tx1_hash,tx2_hash,tx2_success,error_message,block_diff,timestamp\n";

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

function randomDelay(): number {
  return Math.floor(
    Math.random() * (config.maxDelay - config.minDelay + 1) + config.minDelay
  );
}

function generateRandomAddress(): `0x${string}` {
  const randomKey = generatePrivateKey();
  return privateKeyToAccount(randomKey).address;
}

function escapeCSV(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

async function runIteration(iteration: number): Promise<void> {
  const timestamp = new Date().toISOString();
  const delay = randomDelay();

  // Generate new wallet
  const newPrivateKey = generatePrivateKey();
  const newAccount = privateKeyToAccount(newPrivateKey);
  const randomDestination = generateRandomAddress();

  let tx1Hash: Hash = "0x";
  let tx2Hash: Hash | "" = "";
  let tx2Success = false;
  let errorMessage = "";
  let blockDiff: number | "" = "";

  try {
    // Get current nonce for funded wallet
    const fundedNonce = await publicClient.getTransactionCount({
      address: fundedAccount.address,
    });

    // Get current gas price
    const gasPrice = await publicClient.getGasPrice();
    const maxFeePerGas = gasPrice * 2n;
    const maxPriorityFeePerGas = parseGwei("1");

    // Pre-sign TX1: funded wallet -> new wallet
    const tx1Request = {
      to: newAccount.address,
      value: config.fundAmount,
      nonce: fundedNonce,
      gas: 21000n,
      maxFeePerGas,
      maxPriorityFeePerGas,
      chainId,
    };
    const signedTx1 = await fundedAccount.signTransaction(tx1Request);

    // Pre-sign TX2: new wallet -> random address (nonce is 0 for new wallet)
    const tx2Request = {
      to: randomDestination,
      value: config.spendAmount,
      nonce: 0,
      gas: 21000n,
      maxFeePerGas,
      maxPriorityFeePerGas,
      chainId,
    };
    const signedTx2 = await newAccount.signTransaction(tx2Request);

    // Send TX1
    tx1Hash = await publicClient.sendRawTransaction({
      serializedTransaction: signedTx1 as TransactionSerializedEIP1559,
    });
    console.log(`[${iteration}] TX1 sent: ${tx1Hash}`);

    // Wait the random delay
    await sleep(delay);

    // Send TX2
    try {
      tx2Hash = await publicClient.sendRawTransaction({
        serializedTransaction: signedTx2 as TransactionSerializedEIP1559,
      });
      console.log(`[${iteration}] TX2 sent: ${tx2Hash}`);

      // Wait for TX2 to be mined to confirm success
      const tx2Receipt = await publicClient.waitForTransactionReceipt({
        hash: tx2Hash,
        timeout: 60_000,
      });
      tx2Success = tx2Receipt.status === "success";
      if (!tx2Success) {
        errorMessage = "Transaction reverted";
      } else {
        // Fetch TX1 receipt to compute block difference
        const tx1Receipt = await publicClient.waitForTransactionReceipt({
          hash: tx1Hash,
          timeout: 60_000,
        });
        blockDiff = Number(tx2Receipt.blockNumber - tx1Receipt.blockNumber);
        console.log(`[${iteration}] Block diff: ${blockDiff}`);
      }
    } catch (err) {
      const error = err as Error;
      errorMessage = error.message || String(err);
      console.log(`[${iteration}] TX2 failed: ${errorMessage}`);
    }

    // Wait for TX1 to complete (to not leave pending TXs)
    await publicClient.waitForTransactionReceipt({
      hash: tx1Hash,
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
    delay,
    tx1Hash,
    tx2Hash,
    tx2Success,
    escapeCSV(errorMessage),
    blockDiff,
    timestamp,
  ].join(",");

  appendFileSync(CSV_PATH, row + "\n");
  console.log(
    `[${iteration}] Completed - delay: ${delay}ms, success: ${tx2Success}${blockDiff !== "" ? `, block_diff: ${blockDiff}` : ""}`
  );
}

async function main() {
  // Fetch chain ID from RPC
  chainId = await publicClient.getChainId();

  console.log("Monad Blockchain Timing Test");
  console.log("============================");
  console.log(`Chain ID: ${chainId}`);
  console.log(`RPC URL: ${config.rpcUrl}`);
  console.log(`Funded wallet: ${fundedAccount.address}`);
  console.log(`Fund amount: ${config.fundAmount} wei`);
  console.log(`Spend amount: ${config.spendAmount} wei`);
  console.log(`Iterations: ${config.iterations}`);
  console.log(`Delay range: ${config.minDelay}-${config.maxDelay}ms`);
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

  console.log("\nTest complete! Results saved to results.csv");
  console.log("Run 'bun run analyze' to view statistics");
}

main().catch(console.error);
