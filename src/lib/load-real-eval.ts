// Build-time only. No environment files, credentials, or network are accessed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateRealEval, type RealEvalDocument } from "./real-eval";

export function loadRealEval(): {
  data: RealEvalDocument | null;
  invalid: boolean;
} {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(process.cwd(), "src/data/real-eval-v1.json"), "utf8"),
    );
    validateRealEval(value);
    return { data: value, invalid: false };
  } catch (error) {
    return {
      data: null,
      invalid: !(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ),
    };
  }
}
