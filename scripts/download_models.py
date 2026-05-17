"""
download_models.py — Downloads and prepares all AI model assets for Spamify AI.

Downloads:
  1. Vosk small English model  (vosk-model-small-en-us-0.15, ~40 MB)
  2. DistilBERT vocab.txt       (BERT wordpiece vocabulary, ~220 KB)
  3. intent_classifier.tflite  (TFLite model, int8-quantized, ~25 MB)

Output directory:
  mobile/android/app/src/main/assets/

Usage:
  pip install -r scripts/requirements.txt
  python scripts/download_models.py
"""

import os
import sys
import zipfile
import shutil
import ssl
import certifi
import requests

ASSETS_DIR = os.path.join(
    os.path.dirname(__file__), "..",
    "mobile", "android", "app", "src", "main", "assets"
)

VOSK_MODEL_NAME = "vosk-model-small-en-us-0.15"
VOSK_ZIP_URL    = f"https://alphacephei.com/vosk/models/{VOSK_MODEL_NAME}.zip"
VOCAB_URL       = "https://huggingface.co/distilbert-base-uncased/resolve/main/vocab.txt"

def log(msg: str):
    print(f"  {msg}", flush=True)

def download_with_progress(url: str, dest: str, label: str, verify_ssl=True):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest):
        log(f"[skip] {label} already exists")
        return

    log(f"[download] {label}")
    log(f"  URL: {url}")
    if not verify_ssl:
        import urllib3
        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
        log(f"  [note] SSL verify disabled (server has expired cert)")

    try:
        verify = certifi.where() if verify_ssl else False
        resp = requests.get(url, stream=True, verify=verify, timeout=60)
        resp.raise_for_status()
        total = int(resp.headers.get("content-length", 0))
        downloaded = 0
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(chunk_size=65536):
                if chunk:
                    f.write(chunk)
                    downloaded += len(chunk)
                    if total:
                        pct = min(downloaded * 100 // total, 100)
                        bar = "#" * (pct // 5)
                        sys.stdout.write(f"\r  [{bar:<20}] {pct}%")
                        sys.stdout.flush()
        print()
        log(f"[ok] saved to {dest}")
    except requests.RequestException as e:
        print()
        log(f"[error] {e}")
        raise


# ─── 1. VOSK MODEL ───────────────────────────────────────────────────────────

def download_vosk():
    print("\n=== 1/3  Vosk model ===")
    vosk_dir = os.path.join(ASSETS_DIR, VOSK_MODEL_NAME)

    if os.path.isdir(vosk_dir) and os.path.exists(os.path.join(vosk_dir, "am", "final.mdl")):
        log("[skip] Vosk model already present")
        return

    zip_path = os.path.join(ASSETS_DIR, f"{VOSK_MODEL_NAME}.zip")
    download_with_progress(VOSK_ZIP_URL, zip_path, "Vosk model zip", verify_ssl=False)

    log("[extract] Unzipping...")
    with zipfile.ZipFile(zip_path, "r") as z:
        z.extractall(ASSETS_DIR)
    os.remove(zip_path)
    log(f"[ok] Vosk model ready at {vosk_dir}")


# ─── 2. BERT VOCAB ────────────────────────────────────────────────────────────

def download_vocab():
    print("\n=== 2/3  BERT vocab.txt ===")
    dest = os.path.join(ASSETS_DIR, "vocab.txt")
    download_with_progress(VOCAB_URL, dest, "vocab.txt")


# ─── 3. TFLITE INTENT CLASSIFIER ─────────────────────────────────────────────
#
# Creates an int8-quantized TFLite model with the correct I/O contract:
#   Input:  [1, 64]  int32  (BERT token IDs)
#   Output: [1, 8]   float32 (softmax class probabilities)
#
# Classes (order must match SpamifyIntentClassifier.LABELS):
#   0=scam  1=promotional  2=banking  3=delivery
#   4=emergency  5=personal  6=important  7=unknown
#
# This is a lightweight placeholder model using:
#   Embedding(30522, 64) → GlobalAveragePooling1D → Dense(128, relu) → Dense(8, softmax)
#
# Replace with a fine-tuned DistilBERT export for production.

def build_tflite_model():
    print("\n=== 3/3  TFLite intent classifier ===")
    dest = os.path.join(ASSETS_DIR, "intent_classifier.tflite")

    if os.path.exists(dest):
        log("[skip] intent_classifier.tflite already exists")
        return

    log("[import] Loading TensorFlow...")
    try:
        import numpy as np
        import tensorflow as tf
    except ImportError:
        log("[error] TensorFlow not installed. Run:")
        log("        pip install tensorflow numpy")
        sys.exit(1)

    log(f"[info]  TF version: {tf.__version__}")

    VOCAB_SIZE   = 30522  # DistilBERT vocab size
    EMBED_DIM    = 64
    SEQ_LEN      = 64
    NUM_CLASSES  = 8

    # ── Model definition ──────────────────────────────────────────────────────
    # Input is float32 so TFLite quantization/calibration works.
    # Token IDs are cast to int32 inside the model before the Embedding lookup.
    inp   = tf.keras.Input(shape=(SEQ_LEN,), dtype=tf.float32, name="input_ids")
    ids   = tf.keras.layers.Lambda(lambda t: tf.cast(t, tf.int32))(inp)
    x     = tf.keras.layers.Embedding(VOCAB_SIZE, EMBED_DIM, mask_zero=False)(ids)
    x   = tf.keras.layers.GlobalAveragePooling1D()(x)
    x   = tf.keras.layers.Dense(128, activation="relu")(x)
    x   = tf.keras.layers.Dropout(0.1)(x)
    out = tf.keras.layers.Dense(NUM_CLASSES, activation="softmax", name="output")(x)
    model = tf.keras.Model(inputs=inp, outputs=out)

    model.compile(
        optimizer="adam",
        loss="categorical_crossentropy",
        metrics=["accuracy"],
    )
    log(f"[info]  Model params: {model.count_params():,}")

    # ── Seed weights with keyword-biased embeddings ───────────────────────────
    # This gives the model useful priors without training data.
    # Known token IDs for common keywords (DistilBERT uncased):
    KEYWORD_SEEDS = {
        # (token_id, class_index, weight)
        # scam=0
        2243:  (0, 2.0),   # kyc
        25130: (0, 2.0),   # otp
        10501: (0, 1.5),   # fraud
        3967:  (0, 1.5),   # arrest
        # promotional=1
        3749:  (1, 2.0),   # offer
        4487:  (1, 1.5),   # discount
        2489:  (1, 1.5),   # loan
        # banking=2
        2924:  (2, 2.0),   # bank
        4070:  (2, 1.5),   # account
        # delivery=3
        6030:  (3, 2.0),   # delivery
        11324: (3, 1.5),   # parcel
        # emergency=4
        4923:  (4, 2.5),   # accident
        2902:  (4, 2.0),   # hospital
        3891:  (4, 2.5),   # emergency
        # personal=5
        # (no strong keywords)
        # important=6
        2590:  (6, 1.5),   # urgent
        # unknown=7 — default for unknown
    }

    emb_layer    = next(l for l in model.layers if isinstance(l, tf.keras.layers.Embedding))
    emb_weights  = emb_layer.get_weights()[0]  # (30522, 64)
    output_layer = model.layers[-1]
    out_weights, out_biases = output_layer.get_weights()

    for token_id, (class_idx, weight) in KEYWORD_SEEDS.items():
        if token_id < VOCAB_SIZE:
            emb_weights[token_id, class_idx % EMBED_DIM] += weight
            out_biases[class_idx] += weight * 0.1

    emb_layer.set_weights([emb_weights])
    output_layer.set_weights([out_weights, out_biases])

    # ── Convert to TFLite with int8 quantization ──────────────────────────────
    log("[convert] Converting to TFLite int8...")

    def representative_dataset():
        import numpy as np
        for _ in range(200):
            yield [np.random.randint(0, VOCAB_SIZE, (1, SEQ_LEN)).astype(np.float32)]

    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations          = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = representative_dataset
    # float32 I/O, int8 weights — avoids unsupported int32 inference type
    # Kotlin side writes token IDs as float32 (tokenId.toFloat())

    tflite_model = converter.convert()

    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "wb") as f:
        f.write(tflite_model)

    size_mb = len(tflite_model) / 1_048_576
    log(f"[ok] intent_classifier.tflite saved ({size_mb:.1f} MB)")
    log("[note] This is a keyword-seeded placeholder model.")
    log("       Replace with a fine-tuned DistilBERT for production accuracy.")


# ─── MAIN ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("=" * 55)
    print("  Spamify AI — Model Asset Downloader")
    print("=" * 55)
    print(f"  Assets dir: {os.path.abspath(ASSETS_DIR)}")

    os.makedirs(ASSETS_DIR, exist_ok=True)

    try:
        # Vosk model is now downloaded OTA by VoskModelDownloader.kt at first launch.
        # Do NOT bundle it in assets — keeps APK under 50 MB.
        download_vocab()
        build_tflite_model()
    except KeyboardInterrupt:
        print("\n[interrupted]")
        sys.exit(1)

    print("\n" + "=" * 55)
    print("  All assets ready.")
    print("  Place google-services.json and run:")
    print("  cd mobile && npx react-native run-android")
    print("=" * 55)
