/**
 * Static Big-O Time & Space Complexity Analyzer for submitted solutions.
 * Live line-by-line execution tracing is performed by POST /api/v1/submissions/trace.
 */

export interface AlgorithmAnalysis {
  timeComplexity: string;
  timeComplexityName: string;
  timeExplanation: string;
  spaceComplexity: string;
  spaceComplexityName: string;
  spaceExplanation: string;
  approach: string;
  keyInsights: string[];
}

export function analyzeComplexity(code: string, problemSlug: string): AlgorithmAnalysis {
  const cleanCode = (code || "").toLowerCase();

  const hasHashMap =
    cleanCode.includes("hashmap") ||
    cleanCode.includes("dict()") ||
    cleanCode.includes("{}") ||
    cleanCode.includes("new map") ||
    cleanCode.includes("unordered_map");
  const hasSet =
    cleanCode.includes("hashset") ||
    cleanCode.includes("set()") ||
    cleanCode.includes("new set") ||
    cleanCode.includes("unordered_set");
  const hasStack =
    cleanCode.includes("stack") ||
    (cleanCode.includes("append") && cleanCode.includes("pop()")) ||
    (cleanCode.includes("push(") && cleanCode.includes(".pop()"));

  const forMatches = (cleanCode.match(/\bfor\b/g) || []).length;
  const whileMatches = (cleanCode.match(/\bwhile\b/g) || []).length;
  const totalLoops = forMatches + whileMatches;

  if (problemSlug === "two-sum") {
    if (hasHashMap || cleanCode.includes("prevmap") || cleanCode.includes("seen") || cleanCode.includes("lookup")) {
      return {
        timeComplexity: "O(n)",
        timeComplexityName: "Linear Time",
        timeExplanation:
          "Single pass through the array of length n. Hash table lookup and insertion operations run in O(1) amortized time.",
        spaceComplexity: "O(n)",
        spaceComplexityName: "Linear Auxiliary Space",
        spaceExplanation: "Stores at most n key-value pairs in the hash table to track complements.",
        approach: "One-pass Hash Table",
        keyInsights: [
          "Trading O(n) auxiliary space for O(n) optimal time.",
          "Target - current = complement lookup in O(1) time.",
          "Avoids the nested O(n²) loop brute force approach.",
        ],
      };
    }
    return {
      timeComplexity: "O(n²)",
      timeComplexityName: "Quadratic Time",
      timeExplanation: "Nested loops inspect all n * (n - 1) / 2 pairs in the array.",
      spaceComplexity: "O(1)",
      spaceComplexityName: "Constant Space",
      spaceExplanation: "No extra dynamic memory allocated beyond index pointer variables.",
      approach: "Brute Force Pair Check",
      keyInsights: [
        "Check every combination (i, j) where i < j.",
        "Simple to implement with zero extra space.",
        "Can be optimized to O(n) using a hash map.",
      ],
    };
  }

  if (problemSlug === "best-time-to-buy-and-sell-stock") {
    return {
      timeComplexity: "O(n)",
      timeComplexityName: "Linear Time",
      timeExplanation:
        "Single pass through price points, greedily updating the minimum buy price and maximum profit seen so far.",
      spaceComplexity: "O(1)",
      spaceComplexityName: "Constant Space",
      spaceExplanation: "Only uses two scalar variables regardless of input array size.",
      approach: "One-pass Greedy",
      keyInsights: [
        "Track the lowest price seen so far as you iterate.",
        "Calculate potential profit = current_price - min_price.",
        "Maintain running maximum profit in O(1) space.",
      ],
    };
  }

  if (problemSlug === "valid-parentheses") {
    return {
      timeComplexity: "O(n)",
      timeComplexityName: "Linear Time",
      timeExplanation:
        "Iterates through the string of length n once. Each character is pushed and popped at most once in O(1) time.",
      spaceComplexity: "O(n)",
      spaceComplexityName: "Linear Auxiliary Space",
      spaceExplanation: "In the worst case, the stack stores all n characters.",
      approach: "LIFO Stack Matching",
      keyInsights: [
        "Last opened bracket must be the first one closed.",
        "Use a hash map to verify open-close bracket pairs.",
        "Stack must be empty at the end for a valid string.",
      ],
    };
  }

  if (problemSlug === "maximum-subarray") {
    return {
      timeComplexity: "O(n)",
      timeComplexityName: "Linear Time",
      timeExplanation:
        "Kadane's Algorithm makes a single pass through the array, updating the running sum and global maximum.",
      spaceComplexity: "O(1)",
      spaceComplexityName: "Constant Space",
      spaceExplanation: "Only keeps two running numbers: current sum and max sum.",
      approach: "Kadane's Dynamic Programming",
      keyInsights: [
        "Reset negative prefix sums to start fresh from the current element.",
        "Maintain global maximum across all subarrays in O(n) time.",
      ],
    };
  }

  if (problemSlug === "contains-duplicate" && (hasSet || hasHashMap)) {
    return {
      timeComplexity: "O(n)",
      timeComplexityName: "Linear Time",
      timeExplanation: "Single pass checking if element already exists in hash set in O(1) average time.",
      spaceComplexity: "O(n)",
      spaceComplexityName: "Linear Space",
      spaceExplanation: "Stores up to n unique elements in the hash set.",
      approach: "Hash Set Lookup",
      keyInsights: [
        "Hash set provides instant O(1) membership checks.",
        "Early exit as soon as any duplicate element is encountered.",
      ],
    };
  }

  if (problemSlug.includes("binary-search")) {
    return {
      timeComplexity: "O(log n)",
      timeComplexityName: "Logarithmic Time",
      timeExplanation: "Each comparison halves the search interval [left, right], reducing n to 1 in log₂(n) steps.",
      spaceComplexity: "O(1)",
      spaceComplexityName: "Constant Space",
      spaceExplanation: "Iterative binary search only stores three integer pointers: left, mid, and right.",
      approach: "Divide & Conquer Binary Search",
      keyInsights: [
        "Search space is cut in half at every iteration.",
        "Calculate mid = left + (right - left) / 2 to prevent overflow.",
      ],
    };
  }

  if (problemSlug === "3sum") {
    return {
      timeComplexity: "O(n²)",
      timeComplexityName: "Quadratic Time",
      timeExplanation: "Sorting takes O(n log n); outer loop with inner two-pointer scan takes O(n²).",
      spaceComplexity: "O(1) or O(n)",
      spaceComplexityName: "Constant to Linear Space",
      spaceExplanation: "Minimal extra space beyond sorting overhead and output list of triplets.",
      approach: "Sort + Two Pointers",
      keyInsights: [
        "Sort array first so duplicates can be skipped cleanly.",
        "Fix one element and solve Two Sum on remaining slice with two pointers.",
      ],
    };
  }

  if (totalLoops >= 2) {
    return {
      timeComplexity: "O(n²)",
      timeComplexityName: "Quadratic Time",
      timeExplanation: "Contains nested loop iterations resulting in up to n * n operations.",
      spaceComplexity: hasHashMap || hasSet ? "O(n)" : "O(1)",
      spaceComplexityName: hasHashMap || hasSet ? "Linear Auxiliary Space" : "Constant Space",
      spaceExplanation:
        hasHashMap || hasSet
          ? "Allocates dynamic hash table/set proportional to input size."
          : "Stores pointers and primitive scalars only.",
      approach: "Nested Iteration Analysis",
      keyInsights: [
        "Outer loop controls candidate elements; inner loop verifies conditions.",
        "Consider caching or two-pointer techniques to optimize toward O(n).",
      ],
    };
  }

  return {
    timeComplexity: "O(n)",
    timeComplexityName: "Linear Time",
    timeExplanation: "Performs a single linear pass or constant number of operations per element in the input.",
    spaceComplexity: hasHashMap || hasSet || hasStack ? "O(n)" : "O(1)",
    spaceComplexityName: hasHashMap || hasSet || hasStack ? "Linear Space" : "Constant Space",
    spaceExplanation:
      hasHashMap || hasSet || hasStack
        ? "Uses auxiliary data structure storing elements."
        : "Operates with constant O(1) auxiliary variables.",
    approach: "Linear Scan / Pointer Technique",
    keyInsights: [
      "Process each element in sequential order.",
      "Optimal for single-pass data structure algorithms.",
    ],
  };
}
