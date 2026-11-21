// Scenic RTL Nabrah Bridge with interactive leaping bird & growing goal plant perched on the finish cliff.
import { gameUrl, plantStageAsset } from "./assets.js";

const MASCOT_BY_MOOD = {
  idle: "mascot/bird-idle.png",
  jump: "mascot/bird-jump.png",
  wave: "mascot/bird-wave.svg",
  listen: "mascot/bird-listen.svg",
  cheer: "mascot/bird-cheer.svg",
  encourage: "mascot/bird-encourage.svg",
  think: "mascot/bird-think.svg",
  read: "mascot/bird-read-focus.svg",
  fly: "mascot/bird-fly.svg",
};

export function BridgeStage({
  total,
  activeIdx,
  solvedMap,
  trying,
  finished = false,
  leaping = false,
  mood = "idle",
  muted = false,
  onToggleMute,
  onTapBird,
}) {
  const count = Math.max(1, total);
  const solvedCount = Object.keys(solvedMap).length;
  const mascotSrc = gameUrl(MASCOT_BY_MOOD[leaping ? "fly" : mood] || MASCOT_BY_MOOD.idle);
  const plantSrc = gameUrl(plantStageAsset(solvedCount, count));
  const arDigits = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);

  // Continuous RTL horizontal position (percentage from right inside the plank track; 104% perches on finish cliff)
  const birdOffsetPct = finished ? 104 : ((activeIdx + 0.5) / count) * 100;

  return (
    <div class="nb-stage" aria-label="جسر نبرة">
      <div class="nb-step-corner" aria-label={`الخطوة ${Math.min(count, activeIdx + 1)} من ${count}`}>
        {arDigits(finished ? count : Math.min(count, activeIdx + 1))} / {arDigits(count)}
      </div>

      <button
        type="button"
        class="nb-ico-btn nb-mute-corner"
        onClick={onToggleMute}
        aria-label={muted ? "تشغيل الصوت" : "كتم الصوت"}
        title={muted ? "تشغيل الصوت" : "كتم الصوت"}
      >
        <img src={gameUrl(muted ? "ui/icon-sound-off.svg" : "ui/icon-speaker.svg")} alt="" width="22" height="22" loading="eager" decoding="sync" />
      </button>

      {/* Scenic RTL Bridge: Start cliff on right -> Planks + interactive bird -> Finish cliff with growing plant on left */}
      <div class="nb-bridge-track" dir="rtl">
        <img src={gameUrl("bridge/bridge-cliff-right.svg")} alt="" class="nb-cliff nb-cliff-r" loading="eager" decoding="sync" />
        <div class="nb-planks-wrap">
          <button
            type="button"
            class={`nb-mascot-runner ${leaping ? "leaping" : ""} ${mood === "jump" || mood === "cheer" ? "hop" : ""}`}
            style={`inset-inline-start: ${birdOffsetPct}%`}
            onClick={onTapBird}
            aria-label="انقر على الطائر لسماع الكلمة"
            title="انقر لسماع الكلمة"
          >
            <img src={mascotSrc} alt="" class="nb-mascot" loading="eager" decoding="sync" />
          </button>

          <div class="nb-planks" style={`--n:${count}`}>
            {Array.from({ length: count }).map((_, k) => {
              const isSolved = !!solvedMap[k];
              const isActive = !finished && k === activeIdx;
              const plankImg = isSolved
                ? "bridge/bridge-plank-lit.png"
                : isActive && trying
                  ? "bridge/bridge-plank-try.png"
                  : "bridge/bridge-plank-dim.png";
              return (
                <div key={k} class={`nb-plank-slot ${isActive ? "active" : ""} ${isSolved ? "solved" : ""}`}>
                  {isSolved && !isActive && (
                    <img src={gameUrl("rewards/reward-gem.png")} alt="" class="nb-plank-gem" loading="eager" decoding="sync" />
                  )}
                  <img src={gameUrl(plankImg)} alt="" class="nb-plank-img" loading="eager" decoding="sync" />
                </div>
              );
            })}
          </div>
        </div>

        {/* Goal plant grows right on the finish cliff meadow so progress feels spatial & alive! */}
        <div class="nb-finish-cliff">
          <img
            src={plantSrc}
            alt=""
            class={`nb-goal-plant ${solvedCount > 0 ? "pop" : ""}`}
            key={plantSrc}
            loading="eager"
            decoding="sync"
          />
          <img src={gameUrl("bridge/bridge-cliff-left.svg")} alt="" class="nb-cliff nb-cliff-l" loading="eager" decoding="sync" />
        </div>
      </div>
    </div>
  );
}
