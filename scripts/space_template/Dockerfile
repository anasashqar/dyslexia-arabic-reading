# Nabrah API on a Hugging Face Docker Space (CPU basic: 2 vCPU, 16 GB RAM).
FROM python:3.11-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg git ca-certificates build-essential \
    && rm -rf /var/lib/apt/lists/*

# CPU-only torch first (keeps the image small), then the same packages as the Modal image.
RUN pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir \
    transformers soundfile numpy scikit-learn \
    arabic-diacritizer==1.0.0 \
    "fastapi[standard]" python-multipart pydantic huggingface_hub \
    "git+https://github.com/MahmoudAshraf97/ctc-forced-aligner.git"

# Hugging Face runs the container as uid 1000.
RUN useradd -m -u 1000 user && mkdir -p /home/user/app /home/user/data && chown -R user:user /home/user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUTF8=1 \
    PYTHONUNBUFFERED=1 \
    OPENBLAS_NUM_THREADS=2 \
    OMP_NUM_THREADS=2 \
    DYSLEXIA_DATA_DIR=/home/user/data \
    ENABLE_LOCAL_ALIGNER=1 \
    MODAL_ANALYZE_URL= \
    NABRAH_PH_MODEL=anasashqar/nabrah-ph-kids-v2-xlsr
WORKDIR /home/user/app

# Models are baked at build time into the user's caches (alignment, VAD, phoneme ASR); the diacritizer ships in its package.
COPY --chown=user bake_models.py .
RUN --mount=type=secret,id=HF_TOKEN,mode=0444,required=true python bake_models.py

# App code lives in a PRIVATE repo (the public Space holds only this file). Pulled at build time with the
# HF_TOKEN build secret; CODE_VERSION changes on every deploy so this layer is rebuilt.
ARG CODE_VERSION=dev
RUN --mount=type=secret,id=HF_TOKEN,mode=0444,required=true     echo "code $CODE_VERSION" && python -c "from huggingface_hub import snapshot_download; snapshot_download('anasashqar/nabrah-code', repo_type='model', local_dir='/home/user/app', token=open('/run/secrets/HF_TOKEN').read().strip())"

EXPOSE 7860
CMD ["python", "-m", "server.hf_entry"]
