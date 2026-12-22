export function VerdictBadge({
  verdict,
  status,
}: {
  verdict?: string | null;
  status?: string | null;
}) {
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 text-[#FF4F1F]">
        <span className="w-[7px] h-[7px] rounded-full bg-[#FF4F1F]" />
        Failed
      </span>
    );
  }
  if (status === "queued" || status === "processing") {
    return (
      <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border border-[#2A2A2F] text-[#F2EFEA]">
        <span className="w-[7px] h-[7px] rounded-full bg-[#F2EFEA] v-pulse" />
        {status === "processing" ? "Processing" : "Queued"}
      </span>
    );
  }

  const key = verdict || "inconclusive";
  if (key === "likely_authentic") {
    return (
      <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border border-[#C8F169]/35 bg-[#C8F169]/10 text-[#C8F169]">
        <span className="w-[7px] h-[7px] rounded-full bg-[#C8F169]" />
        Authentic
      </span>
    );
  }
  if (key === "likely_ai_generated" || key === "likely_manipulated") {
    return (
      <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 text-[#FF4F1F]">
        <span className="w-[7px] h-[7px] rounded-full bg-[#FF4F1F]" />
        {key === "likely_manipulated" ? "Manipulated" : "Synthetic"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border border-[#2A2A2F] text-[#F2EFEA]">
      <span className="w-[7px] h-[7px] rounded-full bg-[#F2EFEA]" />
      Inconclusive
    </span>
  );
}
