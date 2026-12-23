import DecisionBoard from "../components/decision-board";
import { loadRealEval } from "../lib/load-real-eval";

export default function Home() {
  const real = loadRealEval();
  return <DecisionBoard realEval={real.data} realEvalInvalid={real.invalid} />;
}
