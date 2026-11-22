# Build notebooks/colab_best.ipynb from the tested train_best.py (keys come from Colab Secrets, never typed in cells)
import json, io, tarfile, base64, os
ROOT = r"D:\Projects\دسلكسيا\dyslexia"
SRC = r"C:\Users\sa\AppData\Local\Temp\claude\313e908ab0640a33\5a6dd5f9-9d5f-471d-8949-da9178fb1f81\scratchpad\kaggle\train\train_best.py"
src = open(SRC, encoding="utf-8").read()
compile(src, "train_best.py", "exec")
buf = io.BytesIO()
with tarfile.open(fileobj=buf, mode="w:gz") as t:
    for f in ["__init__", "adapter", "aligner", "phonetics", "refine", "letters", "skills"]:
        t.add(os.path.join(ROOT, "core", f + ".py"), arcname=f"core/{f}.py")
b64 = base64.b64encode(buf.getvalue()).decode()

def code(s): return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": s}
def md(s): return {"cell_type": "markdown", "metadata": {}, "source": s}

keys = """import os
def secret(name):
    try:
        from google.colab import userdata
        return userdata.get(name)
    except Exception:
        import getpass
        return getpass.getpass(name + ': ')
os.environ['KAGGLE_API_TOKEN'] = secret('KAGGLE_API_TOKEN')
!pip -q install 'kaggle>=1.8' librosa huggingface_hub
!mkdir -p /content/data/asmdd
!kaggle datasets download abdelrhmansalah22/arabic-speech-mispronunciation-detection-dataset -p /content/data/asmdd --unzip -q
!find /content/data -name '*.wav' | wc -l"""

upload = """import os
from huggingface_hub import HfApi
try:
    from google.colab import userdata
    tok = userdata.get('HF_TOKEN')
except Exception:
    tok = None
if tok and os.path.isfile('/content/out/nabrah-ph-kids/config.json'):
    api = HfApi(token=tok); user = api.whoami()['name']; repo = f'{user}/nabrah-ph-kids'
    api.create_repo(repo, private=True, exist_ok=True)
    api.upload_folder(folder_path='/content/out/nabrah-ph-kids', repo_id=repo)
    print('uploaded to', repo)
else:
    print('skipped (no HF_TOKEN secret, or base model won)')"""

cells = [
    md("# نبرة: أفضل تجربة (أطفال جدد × كلمات جديدة)\nSecrets (🔑): `KAGGLE_API_TOKEN` و`HF_TOKEN`. ثم T4 GPU ← Run all (~1.5 ساعة)."),
    code("!nvidia-smi -L"),
    code(keys),
    code("import base64, io, tarfile, os\nos.makedirs('/content/data/pkg', exist_ok=True)\ntarfile.open(fileobj=io.BytesIO(base64.b64decode('" + b64 + "')), mode='r:gz').extractall('/content/data/pkg')\nprint(sorted(os.listdir('/content/data/pkg/core')))"),
    code("%%writefile /content/train_best.py\n" + src),
    code("!cd /content && python train_best.py 2>&1 | grep -v -E 'Warning|warn\\(|GradScaler|clip_grad|detach|tot \\+='"),
    code("!cat /content/out/best_summary.json\n!cat /content/out/nabrah-ph-kids/nabrah_decision.json | head -c 600"),
    code(upload),
]
nb = {"cells": cells, "metadata": {"accelerator": "GPU", "colab": {"gpuType": "T4"}, "kernelspec": {"name": "python3", "display_name": "Python 3"}}, "nbformat": 4, "nbformat_minor": 5}
out = os.path.join(ROOT, "notebooks", "colab_best.ipynb")
json.dump(nb, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("built", out, len(src))
