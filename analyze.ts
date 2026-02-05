import { readFileSync, existsSync } from "fs";

const CSV_PATH = "./results.csv";

interface TestResult {
  iteration: number;
  delay_ms: number;
  tx1_hash: string;
  tx2_hash: string;
  tx2_success: boolean;
  error_message: string;
  timestamp: string;
}

function parseCSV(content: string): TestResult[] {
  const results: TestResult[] = [];

  // Parse CSV properly handling multiline quoted fields
  let i = 0;
  const len = content.length;

  // Skip header line
  while (i < len && content[i] !== '\n') i++;
  i++; // Skip the newline

  while (i < len) {
    const fields: string[] = [];

    // Parse one record (may span multiple lines if quoted)
    while (i < len && fields.length < 7) {
      let field = "";

      if (content[i] === '"') {
        // Quoted field - can contain newlines and commas
        i++; // Skip opening quote
        while (i < len) {
          if (content[i] === '"') {
            if (content[i + 1] === '"') {
              // Escaped quote
              field += '"';
              i += 2;
            } else {
              // End of quoted field
              i++; // Skip closing quote
              break;
            }
          } else {
            field += content[i];
            i++;
          }
        }
      } else {
        // Unquoted field
        while (i < len && content[i] !== ',' && content[i] !== '\n' && content[i] !== '\r') {
          field += content[i];
          i++;
        }
      }

      fields.push(field);

      // Skip delimiter
      if (i < len && content[i] === ',') {
        i++;
      } else if (i < len && (content[i] === '\n' || content[i] === '\r')) {
        // End of record
        if (content[i] === '\r' && content[i + 1] === '\n') i++;
        i++;
        break;
      }
    }

    // Skip any remaining empty lines
    while (i < len && (content[i] === '\n' || content[i] === '\r')) {
      i++;
    }

    if (fields.length >= 7) {
      results.push({
        iteration: parseInt(fields[0], 10),
        delay_ms: parseInt(fields[1], 10),
        tx1_hash: fields[2],
        tx2_hash: fields[3],
        tx2_success: fields[4] === "true",
        error_message: fields[5],
        timestamp: fields[6],
      });
    }
  }

  return results;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function analyzeResults(results: TestResult[]): void {
  const total = results.length;
  const successes = results.filter((r) => r.tx2_success);
  const failures = results.filter((r) => !r.tx2_success);

  console.log("Monad Blockchain Timing Test - Analysis");
  console.log("=======================================\n");

  // Overall statistics
  console.log("Overall Statistics:");
  console.log(`  Total iterations: ${total}`);
  console.log(`  Successes: ${successes.length}`);
  console.log(`  Failures: ${failures.length}`);
  console.log(
    `  Success rate: ${((successes.length / total) * 100).toFixed(2)}%`
  );
  console.log("");

  // Delay statistics
  const successDelays = successes.map((r) => r.delay_ms);
  const failureDelays = failures.map((r) => r.delay_ms);

  console.log("Delay Statistics:");
  if (successDelays.length > 0) {
    console.log(`  Successful attempts:`);
    console.log(`    Mean delay: ${mean(successDelays).toFixed(2)}ms`);
    console.log(`    Median delay: ${median(successDelays).toFixed(2)}ms`);
    console.log(`    Min delay: ${Math.min(...successDelays)}ms`);
    console.log(`    Max delay: ${Math.max(...successDelays)}ms`);
  }
  if (failureDelays.length > 0) {
    console.log(`  Failed attempts:`);
    console.log(`    Mean delay: ${mean(failureDelays).toFixed(2)}ms`);
    console.log(`    Median delay: ${median(failureDelays).toFixed(2)}ms`);
    console.log(`    Min delay: ${Math.min(...failureDelays)}ms`);
    console.log(`    Max delay: ${Math.max(...failureDelays)}ms`);
  }
  console.log("");

  // Success rate by delay bucket (100ms / 0.1 second increments)
  const buckets: { min: number; max: number; label: string }[] = [];
  for (let i = 0; i < 4000; i += 100) {
    buckets.push({
      min: i,
      max: i + 100,
      label: `${i}-${i + 100}ms`,
    });
  }

  console.log("Success Rate by Delay Bucket:");
  console.log("  Bucket         | Total | Success | Rate");
  console.log("  ---------------|-------|---------|--------");

  let firstPerfectBucket: string | null = null;

  for (const bucket of buckets) {
    const inBucket = results.filter(
      (r) => r.delay_ms >= bucket.min && r.delay_ms < bucket.max
    );
    const successInBucket = inBucket.filter((r) => r.tx2_success);
    const rate =
      inBucket.length > 0
        ? ((successInBucket.length / inBucket.length) * 100).toFixed(1)
        : "N/A";

    console.log(
      `  ${bucket.label.padEnd(14)} | ${String(inBucket.length).padStart(5)} | ${String(successInBucket.length).padStart(7)} | ${rate}%`
    );

    if (
      firstPerfectBucket === null &&
      inBucket.length > 0 &&
      successInBucket.length === inBucket.length
    ) {
      firstPerfectBucket = bucket.label;
    }
  }
  console.log("");

  // Find minimum delay threshold for consistent success
  console.log("Threshold Analysis:");

  // Sort by delay and find the minimum delay where all subsequent attempts succeed
  const sortedByDelay = [...results].sort((a, b) => a.delay_ms - b.delay_ms);

  // Find minimum successful delay
  const minSuccessDelay =
    successes.length > 0 ? Math.min(...successDelays) : null;
  const maxFailureDelay =
    failures.length > 0 ? Math.max(...failureDelays) : null;

  if (minSuccessDelay !== null) {
    console.log(`  Minimum delay with success: ${minSuccessDelay}ms`);
  }
  if (maxFailureDelay !== null) {
    console.log(`  Maximum delay with failure: ${maxFailureDelay}ms`);
  }

  // Find the "safe" threshold - the delay above which all attempts succeed
  let safeThreshold: number | null = null;
  for (let threshold = 0; threshold <= 4000; threshold += 100) {
    const aboveThreshold = results.filter((r) => r.delay_ms >= threshold);
    if (aboveThreshold.length >= 5) {
      // Need at least 5 samples
      const allSuccess = aboveThreshold.every((r) => r.tx2_success);
      if (allSuccess) {
        safeThreshold = threshold;
        break;
      }
    }
  }

  if (safeThreshold !== null) {
    console.log(
      `  Recommended safe delay: ${safeThreshold}ms (100% success above this)`
    );
  } else {
    console.log(
      "  No clear safe threshold found (failures occur across delay range)"
    );
  }

  if (firstPerfectBucket) {
    console.log(`  First bucket with 100% success: ${firstPerfectBucket}`);
  }
  console.log("");

  // Error analysis
  if (failures.length > 0) {
    const errorCounts = new Map<string, number>();
    for (const failure of failures) {
      const msg = failure.error_message || "Unknown error";
      // Truncate long error messages for grouping
      const shortMsg = msg.length > 80 ? msg.substring(0, 80) + "..." : msg;
      errorCounts.set(shortMsg, (errorCounts.get(shortMsg) || 0) + 1);
    }

    console.log("Error Analysis:");
    const sortedErrors = [...errorCounts.entries()].sort(
      (a, b) => b[1] - a[1]
    );
    for (const [error, count] of sortedErrors.slice(0, 5)) {
      console.log(`  ${count}x: ${error}`);
    }
  }
}

function main(): void {
  if (!existsSync(CSV_PATH)) {
    console.error(
      "Error: results.csv not found. Run 'bun run generate' first."
    );
    process.exit(1);
  }

  const content = readFileSync(CSV_PATH, "utf-8");
  const results = parseCSV(content);

  if (results.length === 0) {
    console.error("Error: No results found in CSV file.");
    process.exit(1);
  }

  analyzeResults(results);
}

main();
