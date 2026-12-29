export function RollingScore({ value }: { value: number | null | undefined }) {
  const text = value === null || value === undefined ? "—" : value.toFixed(1);
  return (
    <span className="rolling-score" aria-label={text}>
      {text}
    </span>
  );
}
