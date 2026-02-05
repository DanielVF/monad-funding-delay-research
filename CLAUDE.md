# Monad Blockchain Timing Test

## Objective

We are testing the Monad blockchain to determine the statistics around fund availability delays. The Monad blockchain has a delay from when funds arrive at an account to when those funds can be spent.

## Test Program Requirements

Build a test program that:

1. Creates a new private key
2. Sends funds to that new account from a known private key
3. Sends funds from the new account to a random address
4. Varies the time between sending the first TX to RPC and the second TX to RPC between 0 and 4 seconds
5. Both transactions should be pre-signed before any are sent

## Tech Stack

- **Runtime**: Bun
- **Blockchain Library**: Viem

## Commands

- `bun run generate` - Run timing tests and output results to CSV
- `bun run analyze` - Read CSV and compute statistics
- `bun run generate-balance` - Run balance visibility tests and output results to CSV
- `bun run analyze-balance` - Read balance CSV and compute statistics
