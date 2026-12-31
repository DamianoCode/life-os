import { instructionSteps } from "./recipe-text";

/** "Przygotowanie": numbered steps, one per line of the instructions. */
export function RecipeSteps({ instructions }: { instructions: string }) {
  const steps = instructionSteps(instructions);
  if (steps.length === 0) return <p className="recipe-steps-empty">Ten przepis nie ma jeszcze opisu przygotowania.</p>;
  if (steps.length === 1) return <p className="recipe-step-single">{steps[0]}</p>;
  return (
    <ol className="recipe-step-list">
      {steps.map((step, index) => <li key={index}><span className="recipe-step-number" aria-hidden="true">{index + 1}</span><p>{step}</p></li>)}
    </ol>
  );
}
