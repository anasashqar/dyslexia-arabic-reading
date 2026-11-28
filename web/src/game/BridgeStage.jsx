// Scenic RTL Nabrah Bridge with interactive hopping bird & clean wooden planks (no overlapping gems/plants clutter).
import { gameUrl } from "./assets.js";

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
  const mascotSrc = gameUrl(MASCOT_BY_MOOD[leaping ? "fly" : mood] || MASCOT_BY_MOOD.idle);
  const arDigits = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const birdOffsetPct = finished ? 104 : ((activeIdx + 0.5) / count) * 100;

  return (
    <div class="nb-stage" aria-label="تمارين نبرة">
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
        <img src={gameUrl(muted ? "ui/icon-sound-off.svg" : "ui/icon-speaker.svg")} alt="" width="20" height="20" />
      </button>

      <div class="nb-bridge-track" dir="rtl">
        <img src={gameUrl("bridge/bridge-cliff-right.svg")} alt="" class="nb-cliff nb-cliff-r" />
        <div class="nb-planks-wrap">
          <button
            type="button"
            class={`nb-mascot-runner ${leaping ? "leaping" : ""} ${mood === "jump" || mood === "cheer" ? "hop" : ""}`}
            style={`inset-inline-start: ${birdOffsetPct}%`}
            onClick={onTapBird}
            aria-label="انقر على الطائر لسماع الكلمة"
            title="انقر لسماع الكلمة"
          >
            <img src={mascotSrc} alt="" class="nb-mascot" />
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
                  <img src={gameUrl(plankImg)} alt="" class="nb-plank-img" />
                </div>
              );
            })}
          </div>
        </div>
        <img src={gameUrl("bridge/bridge-cliff-left.svg")} alt="" class="nb-cliff nb-cliff-l" />
      </div>
    </div>
  );
}
