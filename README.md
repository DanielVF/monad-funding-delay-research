# Monad Blockchain Timing Test

A research tool for measuring fund availability delays on the Monad blockchain. This suite tests the time window between when funds arrive at an account and when those funds become spendable.

![](funding_delay.png)

## Overview

Monad's parallel execution model introduces a delay between fund receipt and fund availability. This tool quantifies that delay through two complementary test methodologies:

1. **Spend Timing Test** - Measures success rates of spending funds at various delays after receipt
2. **Balance Visibility Test** - Measures how quickly balance updates become visible via RPC

## How It Works

### Spend Timing Test (`generate.ts`)

```
┌─────────────────┐     TX1      ┌─────────────────┐
│  Funded Wallet  │ ──────────►  │   New Wallet    │
└─────────────────┘              └────────┬────────┘
                                          │
                                    [DELAY: 0-4s]
                                          │
                                          ▼ TX2
                                 ┌─────────────────┐
                                 │ Random Address  │
                                 └─────────────────┘
```

For each iteration:
1. Generate a fresh keypair
2. Pre-sign both transactions before sending either
3. Send TX1 (fund the new wallet)
4. Wait a randomized delay (configurable range)
5. Send TX2 (spend from the new wallet)
6. Record whether TX2 succeeded or failed

### Balance Visibility Test (`generate-balance.ts`)

```
┌─────────────────┐     TX      ┌─────────────────┐
│  Funded Wallet  │ ──────────► │   New Wallet    │
└─────────────────┘              └────────┬────────┘
                                          │
                                    [POLL BALANCE]
                                    [every 10ms]
                                          │
                                          ▼
                               Record time to visibility
```

For each iteration:
1. Generate a fresh keypair
2. Send funding transaction
3. Poll `getBalance()` every 10ms
4. Record time until non-zero balance appears

## Installation

```bash
bun install
```

## Configuration

Set environment variables or modify `config.ts`:

| Variable | Description | Default |
|----------|-------------|---------|
| `RPC_URL` | Monad RPC endpoint | `http://127.0.0.1:8545` |
| `FUNDED_PRIVATE_KEY` | Private key with test funds | Required |

Configuration parameters in `config.ts`:

```typescript
{
  fundAmount: parseEther("0.01"),    // Amount sent to new wallet
  spendAmount: parseEther("0.000001"), // Amount spent from new wallet
  iterations: 200,                    // Number of test iterations
  minDelay: 1200,                     // Minimum delay in ms
  maxDelay: 2400,                     // Maximum delay in ms
}
```

## Usage

### Run Spend Timing Tests

```bash
# Generate test data
export FUNDED_PRIVATE_KEY=0x...
export RPC_URL=0x...
bun run generate

# Analyze results
bun run analyze
```

### Run Balance Visibility Tests

```bash
# Generate test data
export FUNDED_PRIVATE_KEY=0x... 
export RPC_URL=0x...
bun run generate-balance

# Analyze results
bun run analyze-balance
```

## Output

### Spend Timing Analysis

```
Monad Blockchain Timing Test - Analysis
=======================================

Overall Statistics:
  Total iterations: 200
  Successes: 185
  Failures: 15
  Success rate: 92.50%

Success Rate by Delay Bucket:
  Bucket         | Total | Success | Rate
  ---------------|-------|---------|--------
  1200-1300ms    |    12 |       8 | 66.7%
  1300-1400ms    |    18 |      14 | 77.8%
  ...

Threshold Analysis:
  Minimum delay with success: 1205ms
  Maximum delay with failure: 1892ms
  Recommended safe delay: 2000ms (100% success above this)
```

### Balance Visibility Analysis

```
Monad Blockchain Balance Visibility Test - Analysis
===================================================

Time to Balance Statistics:
  Mean: 1456.23ms
  Median: 1420.00ms
  Std Dev: 245.67ms
  Min: 980.45ms
  Max: 2340.12ms

Percentiles:
  50th: 1420.00ms
  95th: 1890.45ms
  99th: 2100.23ms
```

## Output Files

| File | Description |
|------|-------------|
| `results.csv` | Raw spend timing test results |
| `balance-results.csv` | Raw balance visibility test results |

## Tech Stack

- **Runtime**: [Bun](https://bun.sh/)
- **Blockchain Library**: [Viem](https://viem.sh/)

## Use Cases

- Determining safe delay thresholds for sequential transactions
- Benchmarking RPC node performance
- Understanding Monad's parallel execution characteristics
- Optimizing transaction timing in MEV or trading applications

## License

MIT
