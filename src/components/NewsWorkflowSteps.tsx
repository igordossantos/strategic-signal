export function NewsWorkflowSteps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className="news-workflow-steps" aria-label="News digest workflow">
      {["Gather news", "Select stories", "Generate summary"].map((label, index) => (
        <li key={label} aria-current={step === index + 1 ? "step" : undefined}>
          <span>{String(index + 1).padStart(2, "0")}</span>
          <strong>{label}</strong>
        </li>
      ))}
    </ol>
  );
}
