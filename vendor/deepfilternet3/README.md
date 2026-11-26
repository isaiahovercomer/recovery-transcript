# DeepFilterNet3（瀏覽器版）

- 來源：https://github.com/Rikorose/DeepFilterNet （commit 7b14b895fe7fc42cab72b4a4c1e49c982bd6404b），授權 MIT／Apache-2.0（見 LICENSE-*）
- dfn3-model.bin = models/DeepFilterNet3_onnx.tar.gz（改副檔名，免得伺服器當成 gzip 自動解壓）
- 改動見 wasm.patch：
  1. 門檻改成跟原生 deep-filter 指令一致（-15/35/35 dB、mask MAX）；原本瀏覽器版的預設會讓多數語音框跳過模型，品質差很多
  2. 加 df_process_chunk：一次處理多個 10ms 框，整檔處理時少很多 JS↔WASM 往返
- 建置：`RUSTFLAGS="-C target-feature=+simd128" wasm-pack build --target web --release --features wasm --no-default-features`（libDF 目錄），再用 binaryen `wasm-opt -O3 --enable-simd …`
- 實測（語音＋噪音 5dB 混合，對照乾淨原音 SI-SDR）：原始 5.0 dB → RNNoise 13.9 dB → DeepFilterNet3 19.2 dB；伺服器單執行緒約 0.3 倍即時
