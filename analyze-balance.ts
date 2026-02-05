import { readFileSync, existsSync } from "fs";

const CSV_PATH = "./balance-results.csv";

interface TestResult {
  iteration: number;
  tx_hash: string;
  time_to_balance_ms: number | null;
  final_balance: string;
  error_message: string;
  timestamp: string;
}

function parseCSV(content: string): TestResult[] {
  const results: TestResult[] = [];

  // Parse CSV properly handling multiline quoted fields
  let i = 0;
  const len = content.length;

  // Skip header line
  while (i < len && content[i] !== "\n") i++;
  i++; // Skip the newline

  while (i < len) {
    const fields: string[] = [];

    // Parse one record (may span multiple lines if quoted)
    while (i < len && fields.length < 6) {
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
        while (
          i < len &&
          content[i] !== "," &&
          content[i] !== "\n" &&
          content[i] !== "\r"
        ) {
          field += content[i];
          i++;
        }
      }

      fields.push(field);

      // Skip delimiter
      if (i < len && content[i] === ",") {
        i++;
      } else if (i < len && (content[i] === "\n" || content[i] === "\r")) {
        // End of record
        if (content[i] === "\r" && content[i + 1] === "\n") i++;
        i++;
        break;
      }
    }

    // Skip any remaining empty lines
    while (i < len && (content[i] === "\n" || content[i] === "\r")) {
      i++;
    }

    if (fields.length >= 6) {
      const timeValue = fields[2];
      results.push({
        iteration: parseInt(fields[0], 10),
        tx_hash: fields[1],
        time_to_balance_ms: timeValue ? parseFloat(timeValue) : null,
        final_balance: fields[3],
        error_message: fields[4],
        timestamp: fields[5],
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

function stdDev(values: number[]): number {
  if (values.length === 0) return 0;
  const avg = mean(values);
  const squareDiffs = values.map((value) => Math.pow(value - avg, 2));
  return Math.sqrt(mean(squareDiffs));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (index - lower) * (sorted[upper] - sorted[lower]);
}

function analyzeResults(results: TestResult[]): void {
  const total = results.length;
  const successes = results.filter((r) => r.time_to_balance_ms !== null);
  const failures = results.filter((r) => r.time_to_balance_ms === null);

  console.log("Monad Blockchain Balance Visibility Test - Analysis");
  console.log("===================================================\n");

  // Overall statistics
  console.log("Overall Statistics:");
  console.log(`  Total iterations: ${total}`);
  console.log(`  Successful measurements: ${successes.length}`);
  console.log(`  Failures/Timeouts: ${failures.length}`);
  console.log(
    `  Success rate: ${((successes.length / total) * 100).toFixed(2)}%`
  );
  console.log("");

  // Time to balance statistics
  const times = successes.map((r) => r.time_to_balance_ms as number);

  if (times.length > 0) {
    console.log("Time to Balance Statistics:");
    console.log(`  Mean: ${mean(times).toFixed(2)}ms`);
    console.log(`  Median: ${median(times).toFixed(2)}ms`);
    console.log(`  Std Dev: ${stdDev(times).toFixed(2)}ms`);
    console.log(`  Min: ${Math.min(...times).toFixed(2)}ms`);
    console.log(`  Max: ${Math.max(...times).toFixed(2)}ms`);
    console.log("");

    console.log("Percentiles:");
    console.log(`  10th: ${percentile(times, 10).toFixed(2)}ms`);
    console.log(`  25th: ${percentile(times, 25).toFixed(2)}ms`);
    console.log(`  50th: ${percentile(times, 50).toFixed(2)}ms`);
    console.log(`  75th: ${percentile(times, 75).toFixed(2)}ms`);
    console.log(`  90th: ${percentile(times, 90).toFixed(2)}ms`);
    console.log(`  95th: ${percentile(times, 95).toFixed(2)}ms`);
    console.log(`  99th: ${percentile(times, 99).toFixed(2)}ms`);
    console.log("");

    // Distribution by time bucket (100ms increments, matching analyze.ts)
    const buckets: { min: number; max: number; label: string }[] = [];
    for (let i = 0; i < 4000; i += 100) {
      buckets.push({
        min: i,
        max: i + 100,
        label: `${i}-${i + 100}ms`,
      });
    }

    console.log("Cumulative Distribution by Time Bucket:");
    console.log("  Bucket         | In Bucket | Cumulative | Cumulative %");
    console.log("  ---------------|-----------|------------|-------------");

    let cumulative = 0;
    for (const bucket of buckets) {
      const inBucket = times.filter(
        (t) => t >= bucket.min && t < bucket.max
      ).length;
      cumulative += inBucket;
      const cumulativePct = ((cumulative / total) * 100).toFixed(1);
      console.log(
        `  ${bucket.label.padEnd(14)} | ${String(inBucket).padStart(9)} | ${String(cumulative).padStart(10)} | ${cumulativePct}%`
      );
    }
    console.log("");
  }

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
      "Error: balance-results.csv not found. Run 'bun run generate-balance' first."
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
