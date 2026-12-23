/** Read-only release audit. Reports counts/relative filenames, never matched secret values. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { validateRealEval, applyManualReviews } from "../src/lib/real-eval";
import { calculateRouting } from "../src/lib/routing-calc";
import { DEFAULT_ASSUMPTIONS } from "../src/data/assumptions";
import { releaseText } from "./release-text";

function audit() {
  const paths = [
    ...new Set(
      execFileSync(
        "git",
        ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        { encoding: "utf8" },
      )
        .split("\0")
        .filter(Boolean),
    ),
  ];
  const local = existsSync(".env.local")
    ? parseEnv(readFileSync(".env.local", "utf8"))
    : {};
  const knownSecrets = Object.entries(local)
    .filter(
      ([name, value]) =>
        /(?:API_KEY|TOKEN|SECRET)$/.test(name) &&
        typeof value === "string" &&
        value.trim(),
    )
    .map(([, value]) => value!.trim());
  const totals = {
    actualLocalSecrets: 0,
    credentialPatterns: 0,
    localAbsolutePaths: 0,
    personalEmails: 0,
    personalPhoneNumbers: 0,
    privateCompanyMarkers: 0,
  };
  const normalReferences = {
    syntheticContactSamples: 0,
    credentialVariable: 0,
    shortPrefixIncludingCssAndDetectionRules: 0,
    publicTechnologyNames: 0,
  };
  const affected: string[] = [];
  for (const path of paths) {
    const bytes = readFileSync(path);
    const raw = bytes.toString("utf8");
    const text = releaseText(path, bytes);
    const emails =
      text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g) ?? [];
    const phones = text.match(/\b01[016789][- ]\d{3,4}[- ]\d{4}\b/g) ?? [];
    const exampleEmail = (value: string) =>
      /@example\.(?:com|org|net|test)$/i.test(value);
    const examplePhone = (value: string) =>
      value.replace(/\D/g, "") === "01000000000";
    normalReferences.syntheticContactSamples +=
      emails.filter(exampleEmail).length + phones.filter(examplePhone).length;
    const checks = {
      actualLocalSecrets: knownSecrets.filter(
        (secret) => raw.includes(secret) || text.includes(secret),
      ).length,
      credentialPatterns: (
        text.match(
          /\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})\b/g,
        ) ?? []
      ).length,
      localAbsolutePaths: (
        text.match(/\b[A-Za-z]:[\\/]|\/(?:Users|home)\/[A-Za-z0-9._-]+\//g) ??
        []
      ).length,
      personalEmails: emails.filter((value) => !exampleEmail(value)).length,
      personalPhoneNumbers: phones.filter((value) => !examplePhone(value))
        .length,
      privateCompanyMarkers: (
        text.match(/(?:㈜|주식회사|유한회사)\s*[가-힣A-Za-z0-9]+/g) ?? []
      ).length,
    };
    for (const key of Object.keys(totals) as (keyof typeof totals)[])
      totals[key] += checks[key];
    if (Object.values(checks).some((count) => count > 0)) affected.push(path);
    normalReferences.credentialVariable += (
      text.match(/OPENAI_API_KEY/g) ?? []
    ).length;
    normalReferences.shortPrefixIncludingCssAndDetectionRules += (
      text.match(/sk-/g) ?? []
    ).length;
    normalReferences.publicTechnologyNames += (
      text.match(
        /\b(?:OpenAI|Vercel|Next\.js|React|TypeScript|Tailwind|Vitest|Playwright)\b/g,
      ) ?? []
    ).length;
  }
  const ignored =
    execFileSync("git", ["check-ignore", ".env.local"], {
      encoding: "utf8",
    }).trim() === ".env.local";
  const status = execFileSync(
    "git",
    ["status", "--porcelain", "--untracked-files=all"],
    { encoding: "utf8" },
  );
  const localFileVisible =
    paths.includes(".env.local") ||
    status.split("\n").some((line) => /(?:^|[ /])\.env\.local$/.test(line));
  console.log(
    JSON.stringify(
      {
        candidateFiles: paths.length,
        violations: totals,
        affectedFiles: affected,
        normalReferences,
        localEnvironmentIgnored: ignored,
        localEnvironmentVisibleToCommit: localFileVisible,
      },
      null,
      2,
    ),
  );
  if (
    Object.values(totals).some((count) => count > 0) ||
    !ignored ||
    localFileVisible
  )
    throw new Error("Audit failed");
  if (existsSync("src/data/real-eval-v1.json")) {
    const text = readFileSync("src/data/real-eval-v1.json", "utf8");
    const value: unknown = JSON.parse(text);
    validateRealEval(value);
    const assumptions = structuredClone(DEFAULT_ASSUMPTIONS);
    for (const tier of ["small_llm", "frontier_llm"] as const)
      Object.assign(assumptions.tiers[tier], value.pricing[tier]);
    const metrics = calculateRouting({
      goldenSet: applyManualReviews(value),
      strategy: "hybrid_router",
      monthlyRequests: 10_000,
      assumptions,
    });
    const collectionCostUsd = value.cases.reduce(
      (sum, c) =>
        sum +
        (["small_llm", "frontier_llm"] as const).reduce(
          (s, tier) =>
            s +
            c.results[tier].measurements.reduce(
              (sub, m) =>
                sub +
                (m.inputTokens! * value.pricing[tier].inputUsdPerMillion +
                  m.outputTokens! * value.pricing[tier].outputUsdPerMillion) /
                  1_000_000,
              0,
            ),
          0,
        ),
      0,
    );
    console.log(
      JSON.stringify(
        {
          realData: {
            credentialVariable: (text.match(/OPENAI_API_KEY/g) ?? []).length,
            shortPrefix: (text.match(/sk-/g) ?? []).length,
            validatedCases: value.cases.length,
            completedCalls: value.run.actualRequests,
            collectionCostUsd,
            hybridMonthlyCostUsd: metrics.monthlyCostUsd,
            hybridAccuracy: metrics.accuracy,
            hybridSavings: metrics.costSavingsVsFrontier,
          },
        },
        null,
        2,
      ),
    );
  }
  console.log(
    "PASS. No matched secret values are printed. Human-name/private-company detection also requires contextual review.",
  );
}

try {
  audit();
} catch {
  console.error(
    "Release audit failed safely. Review the reported counts or repository configuration; diagnostic objects are not printed.",
  );
  process.exitCode = 1;
}
