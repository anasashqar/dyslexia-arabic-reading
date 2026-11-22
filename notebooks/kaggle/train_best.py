# Nabrah "best" run: speaker x word held-out evaluation of 3 variants, honest calibration, final model.
#  A = base phoneme model, B = fine-tuned on ASMDD (correct words), C = B + Abjad-Kids children (MIT).
#  Each fold: test = new children saying new words; 20% of training children kept aside to fit the
#  feature combiner and the alarm threshold (never used for fine-tuning) -> recall/false-alarm are honest.
import subprocess, sys, os, json, glob, time, csv, random, re
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "librosa", "huggingface_hub"], check=False)
import numpy as np, torch, librosa
from sklearn.metrics import roc_auc_score
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from transformers import AutoProcessor, Wav2Vec2ForCTC

# pick whichever root actually holds the code (Colab and Kaggle images each contain the other's folders)
DATA = next((r for r in ("/content/data", "/kaggle/input") if glob.glob(r + "/**/core/phonetics.py", recursive=True)), "/kaggle/input")
OUT = "/kaggle/working" if os.path.isdir("/kaggle/working") else "/content/out"
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
def log(*a):
    print(f"[{int(time.time() - T0)}s]", *a, flush=True)
def find(p):
    h = glob.glob(p, recursive=True); return h[0] if h else None

sys.path.insert(0, os.path.dirname(os.path.dirname(find(DATA + "/**/core/phonetics.py"))))
from core.phonetics import g2p, class_logprobs, analyze_word_lp
random.seed(0); np.random.seed(0); torch.manual_seed(0)
DEV = "cuda" if torch.cuda.is_available() else "cpu"
SMOKE = os.environ.get("NABRAH_SMOKE") == "1"  # tiny CPU dry run to catch bugs before the real run
EPOCHS = 1 if SMOKE else int(os.environ.get("NABRAH_EPOCHS", "3"))
ABJ_CAP = 2 if SMOKE else int(os.environ.get("NABRAH_ABJ_CAP", "45"))  # clips per Abjad class
NF = 2 if SMOKE else 5
def AUC(y, s):
    y = np.asarray(y)
    return round(float(roc_auc_score(y, s)), 3) if 0 < y.sum() < len(y) else float("nan")


VOC = {1:"نَعَمْ",2:"رَجُلٌ",3:"بِخَيْرٍ",4:"شَخْصٌ",5:"الْوَقْتُ",6:"الْيَوْمُ",7:"صَحِيحٌ",8:"أَسْتَطِيعُ",9:"شُكْرًا",10:"النَّاسُ",
11:"أَعْلَمُ",12:"رَائِعٌ",13:"مَرْحَبًا",14:"آسِفٌ",15:"تَعَالَ",16:"بِالطَّبْعِ",17:"الْعَالَمُ",18:"الْحَقِيقَةُ",19:"اللَّيْلَةَ",20:"أُمِّي",
21:"الطَّرِيقُ",22:"عَمَلٌ",23:"الْجَمِيعُ",24:"جَيِّدَةٌ",25:"الْمَالُ",26:"الذَّهَابُ",27:"أَرْجُوكَ",28:"الْمَنْزِلُ",29:"الْحَيَاةُ",30:"انْتَظِرْ",
31:"الرِّجَالُ",32:"اللَّهُ",33:"الْبَابُ",34:"جَمِيلٌ",35:"الشُّرْطَةُ",36:"السَّيَّارَةُ",37:"النَّارُ",38:"عَظِيمٌ",39:"الْخَيْرُ",40:"حَالُكَ",
41:"لِلْغَايَةِ",42:"فَتَاةٌ",43:"كَبِيرَةٌ",44:"آسِفَةٌ",45:"الْأَرْضُ",46:"الْبَيْتُ",47:"صَبَاحُ",48:"أَلَمٌ",49:"لَحْظَةٌ",50:"بِالضَّبْطِ",
51:"رَقْمٌ",52:"طَرِيقٌ",53:"الْمَدِينَةُ",54:"الرَّئِيسُ",55:"صَدِيقِي",56:"سَاعَةٌ",57:"غُرْفَةٌ",58:"عَامٌ",59:"الْأَطْفَالُ",60:"سَنَةٌ",
61:"الْمَدْرَسَةُ",62:"الصَّبَاحُ",63:"الْمَاءُ",64:"التَّحَدُّثُ",65:"السَّاعَةُ",66:"اللَّيْلُ",67:"نِهَايَةٌ",68:"حَيَاةٌ",69:"الْوَاقِعُ",70:"الطِّفْلُ",
71:"دُكْتُورٌ",72:"الْهَاتِفُ",73:"الطَّعَامُ",74:"فَرِيقٌ",75:"الْفَتَى",76:"اللِّقَاءُ",77:"نَظْرَةٌ",78:"النِّسَاءُ",79:"الْعَشَاءُ",80:"الْأُسْبُوعُ",
81:"وَلَدٌ",82:"رِسَالَةٌ",83:"عَائِلَةٌ",84:"الْقَائِدُ",85:"الْمَرْأَةُ",86:"الطَّبِيبُ",87:"اسْمٌ",88:"النُّقُودُ",89:"الْكَلَامُ",90:"مَدِينَةٌ",
91:"مَسَاءٌ",92:"الشَّمْسُ",93:"ارْجُوكَ",94:"السَّمَاءُ",95:"الزَّوَاجُ",96:"أَصْدِقَاءُ",97:"مَكْتَبٌ",98:"الْبَحْرُ",99:"الْكِتَابُ",100:"الشَّارِعُ"}

# Abjad-Kids classes whose spoken form is unambiguous MSA (letter names and words with dialect-variable
# q/th/dh/zh are excluded so the model is never taught that a dialect sound IS the standard one).
ABJ = {"Abyad":"أَبْيَض","Ahmar":"أَحْمَر","Akhdar":"أَخْضَر","Asfar":"أَصْفَر","Aswad":"أَسْوَد","Banafsajy":"بَنَفْسَجِي","Bonny":"بُنِّي","Zahry":"زَهْرِي",
"Arbaa":"أَرْبَعَة","Arbaen":"أَرْبَعِين","Ashara":"عَشَرَة","Eshreen":"عِشْرِين","Khamsa":"خَمْسَة","Khamseen":"خَمْسِين","Meya":"مِيَّة","Sabaa":"سَبْعَة",
"Sabeen":"سَبْعِين","Sefer":"صِفْر","Seta":"سِتَّة","Steen":"سِتِّين","Tesaa":"تِسْعَة","Teseen":"تِسْعِين","Wahed":"وَاحِد",
"Arnab":"أَرْنَب","Asfour":"عُصْفُور","Assal":"عَسَل","Bab":"بَاب","Beit":"بَيْت","Dalu":"دَلْو","Daraj":"دَرَج","Defda":"ضِفْدَع","Ders":"ضِرْس","Dob":"دُبّ",
"Fam":"فَم","Farasha":"فَرَاشَة","Feel":"فِيل","Ghaba":"غَابَة","Ghaima":"غَيْمَة","Ghazal":"غَزَال","Hadeya":"هَدِيَّة","Halib":"حَلِيب","Hasoub":"حَاسُوب",
"Hatef":"هَاتِف","Helal":"هِلَال","Jamal":"جَمَل","Jaras":"جَرَس","Jondy":"جُنْدِي","Kalb":"كَلْب","Ketab":"كِتَاب","Khait":"خَيْط","Kharouf":"خَرُوف",
"Khobz":"خُبْز","Kora":"كُرَة","Lahma":"لَحْمَة","Leimon":"لَيْمُون","Lesan":"لِسَان","Maa":"مَاء","Masjed":"مَسْجِد","Najm":"نَجْم","Namla":"نَمْلَة",
"Patta":"بَطَّة","Raml":"رَمْل","Resha":"رِيشَة","Romman":"رُمَّان","Saa":"سَاعَة","Sama":"سَمَاء","Saroukh":"صَارُوخ","Sennara":"صِنَّارَة","Shajara":"شَجَرَة",
"Shams":"شَمْس","Shouka":"شَوْكَة","Sokar":"سُكَّر","Taera":"طَائِرَة","Tamr":"تَمْر","Tawous":"طَاوُوس","Tefel":"طِفْل","Telfaz":"تِلْفَاز","Tofaha":"تُفَّاحَة",
"Wajh":"وَجْه","Walad":"وَلَد","Warda":"وَرْدَة","Yad":"يَد","Yassmin":"يَاسَمِين","Zahra":"زَهْرَة","Zaiton":"زَيْتُون","Zarafa":"زَرَافَة"}

DIAC = re.compile(r"[ً-ْٰـ]")
def skel(w):
    w = DIAC.sub("", w)
    w = re.sub(r"^(وال|بال|لل|ال)", "", w)
    return w.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ة", "ه").replace("ى", "ي")

# ---------------- data
MID = "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
proc = AutoProcessor.from_pretrained(MID)
vocab = proc.tokenizer.get_vocab(); id2tok = {v: k for k, v in vocab.items()}

def load_clip(path):
    y, _ = librosa.load(path, sr=16000, mono=True)
    yt, _ = librosa.effects.trim(y, top_db=35)
    if len(yt) < 0.25 * 16000:
        yt = y
    yt = yt[: 4 * 16000]
    peak = float(np.max(np.abs(yt)) or 1.0)
    return (yt / peak * 0.9).astype(np.float32)

def target(word):
    # last pause rendering = without the final "h" of ta marbuta (children say "saa'a", not "saa'ah")
    return [vocab[t] for t in g2p(word).pause[-1] if t in vocab]

csv_path = find(DATA + "/**/ASMDD.csv"); root = os.path.dirname(csv_path)
items = []
for r in csv.DictReader(open(csv_path, encoding="utf-8")):
    m_ = re.match(r"\d+", r["Word ID"].strip()); wid = int(m_.group()) if m_ else -1
    word = VOC.get(wid); src = os.path.join(root, r["Path"])
    if word is None or not os.path.exists(src):
        continue
    try:
        a = load_clip(src)
    except Exception:
        continue
    items.append({"spk": r["Speaker ID"], "wid": wid, "word": word, "skel": skel(word), "wrong": r["Pronunciation"] == "Wrong",
                  "audio": a, "labels": target(word)})
if SMOKE:
    keep = sorted({i["spk"] for i in items})[:8]
    items = [i for i in items if i["spk"] in keep]
log("ASMDD items", len(items), "wrong", sum(i["wrong"] for i in items), "speakers", len({i["spk"] for i in items}))

from huggingface_hub import HfApi, hf_hub_download
from concurrent.futures import ThreadPoolExecutor
_all = [f for f in HfApi().list_repo_files("Aziz-snoubra/Abjad-Kids", repo_type="dataset") if f.endswith(".wav")]
_by = {}
for f in _all:
    parts = f.split("/")
    if len(parts) >= 3 and parts[1] in ABJ:
        _by.setdefault(parts[1], []).append(f)
_pick = []
for c, fs in _by.items():
    fs = sorted(fs); random.Random(c).shuffle(fs); _pick += fs[:ABJ_CAP]
log("Abjad files to fetch", len(_pick), "of", len(_all))
def _dl(f):
    try:
        return hf_hub_download("Aziz-snoubra/Abjad-Kids", f, repo_type="dataset", local_dir=OUT + "/abjad")
    except Exception:
        return None
with ThreadPoolExecutor(32) as ex:
    _paths = [p for p in ex.map(_dl, _pick) if p]
log("Abjad fetched", len(_paths))
abj_dir = OUT + "/abjad"
abj = []
for c, word in ABJ.items():
    files = sorted(glob.glob(f"{abj_dir}/*/{c}/*.wav"))
    random.Random(c).shuffle(files)
    for f in files[:ABJ_CAP]:
        try:
            a = load_clip(f)
        except Exception:
            continue
        b = os.path.basename(f).split("_")
        abj.append({"spk": "abj:" + (b[1] if len(b) > 2 else "?"), "word": word, "skel": skel(word), "wrong": False,
                    "audio": a, "labels": target(word)})
log("Abjad items", len(abj), "classes", len(ABJ), "speakers", len({x["spk"] for x in abj}))

# ---------------- scoring
@torch.no_grad()
def features(model, its, bs=16):
    model.eval(); out = []
    for b in range(0, len(its), bs):
        batch = its[b:b + bs]
        enc = proc([x["audio"] for x in batch], sampling_rate=16000, return_tensors="pt", padding=True, return_attention_mask=True)
        with torch.autocast("cuda", dtype=torch.float16, enabled=DEV == "cuda"):
            lg = model(enc.input_values.to(DEV), attention_mask=enc.attention_mask.to(DEV)).logits.float()
        lens = model._get_feat_extract_output_lengths(enc.attention_mask.sum(1)).tolist()
        lsm = torch.log_softmax(lg, -1)
        for k, x in enumerate(batch):
            L = int(lens[k]); logits = lg[k, :L].cpu().numpy()
            # CTC log-likelihood of the expected phonemes, per phoneme, minus best-path likelihood
            tgt = torch.tensor(x["labels"], dtype=torch.long)
            nll = torch.nn.functional.ctc_loss(lsm[k, :L].unsqueeze(1).cpu(), tgt.unsqueeze(0), torch.tensor([L]), torch.tensor([len(tgt)]),
                                               blank=vocab["[PAD]"], reduction="sum", zero_infinity=True).item()
            best = float(lsm[k, :L].max(-1).values.sum().cpu())
            f = {"ctc_pp": -nll / max(len(tgt), 1), "ctc_gap": (-nll - best) / max(len(tgt), 1)}
            try:
                wp = analyze_word_lp(class_logprobs(logits, id2tok), x["word"], tashkeel_source="teacher")
            except Exception:
                wp = None
            g = [v for v in (wp.gop if wp else []) if v is not None]
            f.update(gop_min=min(g) if g else -10.0, gop_mean=float(np.mean(g)) if g else -10.0,
                     spf=wp.score_per_frame if wp else -10.0, strength=-(wp.strength if wp else 10.0),
                     flagged=0.0 if (wp and wp.kind == "ok") else -1.0)
            out.append(f)
    return out

FEATS = ["ctc_pp", "ctc_gap", "gop_min", "gop_mean", "spf", "strength", "flagged"]
def aucs(feats, its):
    y = np.array([x["wrong"] for x in its]); res = {}
    for k in FEATS:
        s = np.array([f[k] for f in feats])
        res[k] = round(float(roc_auc_score(y, -s)), 3)  # lower score = more likely Wrong
    return res

def finetune(train_its, epochs=4, bs=8, lr=3e-5):
    model = Wav2Vec2ForCTC.from_pretrained(MID, ctc_zero_infinity=True, ctc_loss_reduction="mean").to(DEV)
    model.freeze_feature_encoder(); model.train()
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=lr, weight_decay=0.01)
    scaler = torch.amp.GradScaler("cuda", enabled=DEV == "cuda")
    steps = epochs * ((len(train_its) + bs - 1) // bs); sched = torch.optim.lr_scheduler.OneCycleLR(opt, lr, total_steps=steps, pct_start=0.1)
    for ep in range(epochs):
        random.shuffle(train_its); tot = 0.0
        for b in range(0, len(train_its), bs):
            batch = train_its[b:b + bs]
            enc = proc([x["audio"] for x in batch], sampling_rate=16000, return_tensors="pt", padding=True, return_attention_mask=True)
            ml = max(len(x["labels"]) for x in batch)
            lab = torch.full((len(batch), ml), -100, dtype=torch.long)
            for k, x in enumerate(batch):
                lab[k, :len(x["labels"])] = torch.tensor(x["labels"])
            with torch.autocast("cuda", dtype=torch.float16, enabled=DEV == "cuda"):
                loss = model(enc.input_values.to(DEV), attention_mask=enc.attention_mask.to(DEV), labels=lab.to(DEV)).loss
            opt.zero_grad(); scaler.scale(loss).backward(); scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0); scaler.step(opt); scaler.update(); sched.step()
            tot += float(loss)
        log(f"  epoch {ep + 1} loss {tot / max(1, len(train_its) // bs):.3f}")
    model.eval(); return model

FEATS = ["ctc_pp", "ctc_gap", "gop_min", "gop_mean", "spf", "strength", "flagged"]
def mat(fs):
    return np.array([[f[k] for k in FEATS] for f in fs])
Y = np.array([i["wrong"] for i in items])

# ---------------- base features once (no training -> usable everywhere)
base = Wav2Vec2ForCTC.from_pretrained(MID).to(DEV)
BASE = features(base, items)
del base; torch.cuda.empty_cache()
log("base features done")

spk = sorted({i["spk"] for i in items}); wds = sorted({i["wid"] for i in items})
rs = np.random.RandomState(0); rs.shuffle(spk); rs.shuffle(wds)
sfold = {s: k % NF for k, s in enumerate(spk)}; wfold = {w: k % NF for k, w in enumerate(wds)}

pooled = {v: {"y": [], "single": [], "lr": [], "alarm": []} for v in "ABC"}
fold_rows = []
for k in range(NF):
    test = [j for j, i in enumerate(items) if sfold[i["spk"]] == k and wfold[i["wid"]] == k]
    train_spk = [s for s in spk if sfold[s] != k]
    calib_spk = set(train_spk[: max(3, len(train_spk) // 5)])
    calib = [j for j, i in enumerate(items) if i["spk"] in calib_spk and wfold[i["wid"]] != k]
    ft = [i for i in items if sfold[i["spk"]] != k and i["spk"] not in calib_spk and wfold[i["wid"]] != k and not i["wrong"]]
    test_skel = {items[j]["skel"] for j in test}
    abj_ok = [x for x in abj if x["skel"] not in test_skel]
    log(f"fold {k}: test {len(test)} ({int(Y[test].sum())} wrong) | calib {len(calib)} | ft {len(ft)} | abjad {len(abj_ok)}")
    row = {"fold": k, "n_test": len(test), "wrong_test": int(Y[test].sum())}
    for v in "ABC":
        if v == "A":
            fc = [BASE[j] for j in calib]; fte = [BASE[j] for j in test]
        else:
            m = finetune(list(ft) + (list(abj_ok) if v == "C" else []), epochs=EPOCHS)
            fc = features(m, [items[j] for j in calib]); fte = features(m, [items[j] for j in test])
            del m; torch.cuda.empty_cache()
        clf = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced")).fit(mat(fc), Y[calib])
        pc = clf.predict_proba(mat(fc))[:, 1]; pt = clf.predict_proba(mat(fte))[:, 1]
        thr = float(np.quantile(pc[~Y[calib]], 0.80))  # 20% false alarms on the calibration children
        yt = Y[test]; single = -np.array([f["gop_mean"] for f in fte])
        row[v] = {"auc_lr": AUC(yt, pt), "auc_gop_mean": AUC(yt, single),
                  "recall": round(float((pt[yt] >= thr).mean()), 3), "false_alarm": round(float((pt[~yt] >= thr).mean()), 3)}
        pooled[v]["y"] += yt.tolist(); pooled[v]["lr"] += pt.tolist(); pooled[v]["alarm"] += (pt >= thr).tolist()
        pooled[v]["single"] += single.tolist()
        log(f"  {v}", row[v])
    fold_rows.append(row)
    json.dump(fold_rows, open(OUT + "/best_folds.json", "w"), indent=1)

summary = {"note": "test = new children x new words; threshold fixed on separate calibration children", "epochs": EPOCHS, "abjad_cap": ABJ_CAP}
for v in "ABC":
    y = np.array(pooled[v]["y"]); a = np.array(pooled[v]["alarm"])
    summary[v] = {"auc_lr": AUC(y, pooled[v]["lr"]), "auc_gop_mean": AUC(y, pooled[v]["single"]),
                  "auc_lr_fold_mean": round(float(np.nanmean([r[v]["auc_lr"] for r in fold_rows])), 3),
                  "auc_lr_fold_std": round(float(np.nanstd([r[v]["auc_lr"] for r in fold_rows])), 3),
                  "recall": round(float(a[y].mean()), 3), "false_alarm": round(float(a[~y].mean()), 3)}
best = max("ABC", key=lambda v: summary[v]["auc_lr_fold_mean"]); summary["best"] = best
log("SUMMARY", json.dumps(summary, indent=1))
json.dump(summary, open(OUT + "/best_summary.json", "w"), indent=1)

# ---------------- final model: 85% of children train, 15% calibrate the combiner + threshold
rs2 = np.random.RandomState(1); sp = list(spk); rs2.shuffle(sp); cal = set(sp[: max(3, len(sp) * 15 // 100)])
calj = [j for j, i in enumerate(items) if i["spk"] in cal]
if best != "A":
    tr = [i for i in items if i["spk"] not in cal and not i["wrong"]] + (abj if best == "C" else [])
    m = finetune(tr, epochs=EPOCHS)
    fc = features(m, [items[j] for j in calj])
else:
    fc = [BASE[j] for j in calj]
sc = StandardScaler().fit(mat(fc)); lr = LogisticRegression(max_iter=2000, class_weight="balanced").fit(sc.transform(mat(fc)), Y[calj])
p = lr.predict_proba(sc.transform(mat(fc)))[:, 1]
decision = {"variant": best, "features": FEATS, "scaler_mean": sc.mean_.tolist(), "scaler_scale": sc.scale_.tolist(),
            "coef": lr.coef_[0].tolist(), "intercept": float(lr.intercept_[0]),
            "threshold_fpr20": float(np.quantile(p[~Y[calj]], 0.80)), "base_model": MID, "results": summary}
save_dir = OUT + "/nabrah-ph-kids"
os.makedirs(save_dir, exist_ok=True)
if best != "A":
    m.half().save_pretrained(save_dir); proc.save_pretrained(save_dir)
json.dump(decision, open(save_dir + "/nabrah_decision.json", "w"), indent=1)
log("saved", save_dir, "variant", best)
