// Calm, minimal RTL progress bar for Nabrah Bridge (replaces noisy cliffs, gems, and busy backgrounds).
import { gameUrl } from "./assets.js";

export function BridgeStage({
  total,
  activeIdx,
  solvedMap,
  trying,
  finished = false,
  muted = false,
  onToggleMute,
}) {
  const count = Math.max(1, total);
  const current = finished ? count : Math.min(count, activeIdx + 1);

  return (
    <div class="nb-stage-calm" aria-label="تقدم التدريب">
      <span class="nb-step-txt">
        التمرين {current} من {count}
      </span>

      <div class="nb-dots-track" dir="rtl" aria-hidden="true">
        {Array.from({ length: count }).map((_, k) => {
          const isSolved = !!solvedMap[k];
          const isActive = !finished && k === activeIdx;
          return (
            <i
              key={k}
              class={`nb-prog-seg ${isSolved ? "done" : ""} ${isActive ? "cur" : ""} ${isActive && trying ? "try" : ""}`}
            />
          );
        })}
      </div>

      <button
        type="button"
        class="btn sm ico"
        onClick={onToggleMute}
        aria-label={muted ? "تشغيل الصوت" : "كتم الصوت"}
        title={muted ? "تشغيل الصوت" : "كتم الصوت"}
      >
        <img src={gameUrl(muted ? "ui/icon-sound-off.svg" : "ui/icon-speaker.svg")} alt="" width="18" height="18" />
      </button>
    </div>
  );
}
