interface VeritasMarkProps {
  size?: number;
  plate?: string | null;
  bars?: string;
  accent?: string;
}

export function VeritasMark({
  size = 34,
  plate = "#0B0B0C",
  bars = "#F2EFEA",
  accent = "#FF4F1F",
}: VeritasMarkProps) {
  const heights = [30, 20, 10, 20, 30];
  const xs = [10, 17, 24, 31, 38];
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      {plate && <rect width="48" height="48" rx="12" fill={plate} />}
      {heights.map((h, i) => (
        <rect
          key={i}
          x={xs[i] - 2}
          y={24 - h / 2}
          width="4"
          height={h}
          rx="2"
          fill={i === 2 ? accent : bars}
        />
      ))}
    </svg>
  );
}

export function VeritasLockup({
  size = 34,
  textColor = "#F2EFEA",
  accent = "#FF4F1F",
  plate = "#0B0B0C",
}: {
  size?: number;
  textColor?: string;
  accent?: string;
  plate?: string | null;
}) {
  return (
    <div className="inline-flex items-center" style={{ gap: Math.round(size * 0.3) }}>
      <VeritasMark size={size} plate={plate} bars={textColor} accent={accent} />
      <span
        className="font-bold tracking-[-0.045em] inline-flex items-baseline leading-none"
        style={{ color: textColor, fontSize: Math.round(size * 0.66) }}
      >
        veritas
        <i
          className="inline-block rounded-full"
          style={{
            width: "0.2em",
            height: "0.2em",
            background: accent,
            marginLeft: "0.06em",
            transform: "translateY(-0.02em)",
          }}
        />
      </span>
    </div>
  );
}
