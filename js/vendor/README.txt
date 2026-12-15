Third-party code that ships with the page (nothing is loaded from the internet at run time).

driver.js.iife.js, driver.css   Driver.js 1.14.0, MIT licence (driver.js-LICENSE.txt), by Kamran Ahmed.
                                Source: https://github.com/kamranahmedse/driver.js, npm package "driver.js".
                                Copied unmodified from the package's dist/ folder (driver.js.iife.js, driver.css). Used for the guided tour (js/tour.js, js/app.js).
To update: npm pack driver.js@<version>, copy those two files and the licence, and update this note and the references list in data.html.

flatpickr.min.js, flatpickr.min.css   flatpickr 4.6.13, MIT licence (flatpickr-LICENSE.txt), by Gregory Petrosyan.
                                Source: https://github.com/flatpickr/flatpickr, npm package "flatpickr".
                                Copied unmodified from the package's dist/ folder. Used for the timeline's start-date calendar (js/app.js); its colours are set in style.css.
To update: npm pack flatpickr@<version>, copy those two files and the licence, and update this note and the references list in data.html.

ort/   ONNX Runtime Web 1.31.1, MIT licence (ort/LICENSE-onnxruntime.txt), by Microsoft. Source: npm package "onnxruntime-web" (dist/ folder).
       Copied unmodified: ort.wasm.min.js, ort-wasm-simd-threaded.wasm, and ort-wasm-simd-threaded.mjs which is renamed ort-wasm-simd-threaded.module.js
       (the same text; the site only serves .js, and js/segworker.js points the runtime at the new name). Runs the camera AI (js/segworker.js).
       To update: npm pack onnxruntime-web@<version>, copy those three files, the licence and update this note and data.html.
../../models/segformer-b0-ade-int8.onnx   SegFormer-B0 fine-tuned on ADE20K, int8-quantised ONNX by Xenova (model_quantized.onnx in the Hugging Face repository
       Xenova/segformer-b0-finetuned-ade-512-512; sha256 9a98d6da...56bb, which js/segtype.js checks), converted from NVIDIA's nvidia/segformer-b0-finetuned-ade-512-512.
       NVIDIA Source Code License: NON-COMMERCIAL use only (research or evaluation), copy in ../../models/LICENSE-segformer.txt. Used for the camera AI.
