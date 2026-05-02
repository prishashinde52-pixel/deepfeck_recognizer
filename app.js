const fileInput = document.querySelector("#fileInput");
const chooseButton = document.querySelector("#chooseButton");
const dropZone = document.querySelector("#dropZone");
const resetButton = document.querySelector("#resetButton");
const analysisView = document.querySelector("#analysisView");
const imagePreview = document.querySelector("#imagePreview");
const videoPreview = document.querySelector("#videoPreview");
const canvas = document.querySelector("#analysisCanvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });

const scoreValue = document.querySelector("#scoreValue");
const scoreLabel = document.querySelector("#scoreLabel");
const scoreArc = document.querySelector("#scoreArc");
const verdictText = document.querySelector("#verdictText");
const verdictDot = document.querySelector("#verdictDot");
const progressText = document.querySelector("#progressText");
const signalList = document.querySelector("#signalList");
const textureMeter = document.querySelector("#textureMeter");
const compressionMeter = document.querySelector("#compressionMeter");
const lightingMeter = document.querySelector("#lightingMeter");
const flickerMeter = document.querySelector("#flickerMeter");
const reportList = document.querySelector("#reportList");
const navLinks = document.querySelectorAll(".nav-link");
const truthButtons = document.querySelectorAll("[data-truth]");
const truthStatus = document.querySelector("#truthStatus");

const DETECTOR_VERSION = "Detector v10";
const RING_LENGTH = 326.73;
let currentUrl = null;
let currentFileName = "";
let currentAnalysis = null;
let selectedTruth = null;
let reports = [];

chooseButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));
resetButton.addEventListener("click", reset);
window.addEventListener("hashchange", setActiveNav);

for (const button of truthButtons) {
  button.addEventListener("click", () => setTruth(button.dataset.truth));
}

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("dragging");
  });
}

for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
  });
}

dropZone.addEventListener("drop", (event) => {
  const [file] = event.dataTransfer.files;
  handleFile(file);
});

dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});

async function handleFile(file) {
  if (!file) return;

  resetMedia();
  showAnalysis();
  setProgress("Preparing file...");
  currentFileName = file.name;

  currentUrl = URL.createObjectURL(file);

  try {
    if (file.type.startsWith("image/")) {
      imagePreview.src = currentUrl;
      imagePreview.classList.remove("hidden");
      await imagePreview.decode();
      const metadata = await scanFileMetadata(file);
      const result = analyzeImageElement(imagePreview, metadata);
      renderResult(result, "Image analysis complete", file.name, "Image");
    } else if (file.type.startsWith("video/")) {
      videoPreview.src = currentUrl;
      videoPreview.classList.remove("hidden");
      await waitForVideoMetadata(videoPreview);
      const metadata = await scanFileMetadata(file);
      const result = await analyzeVideoElement(videoPreview, metadata);
      renderResult(result, "Video analysis complete", file.name, "Video");
    } else {
      throw new Error("Unsupported file type. Please choose an image or video.");
    }
  } catch (error) {
    setProgress(error.message);
    renderResult(emptyResult(["Analysis could not be completed for this file."]), "Error");
  }
}

function analyzeImageElement(image, metadata) {
  drawToCanvas(image.videoWidth || image.naturalWidth, image.videoHeight || image.naturalHeight, image);
  const frame = getFrameFeatures();
  return scoreFeatures({ frames: [frame], duration: 0, metadata });
}

async function analyzeVideoElement(video, metadata) {
  const frameCount = Math.min(28, Math.max(10, Math.floor((video.duration || 8) * 1.5)));
  const frames = [];

  video.pause();
  for (let index = 0; index < frameCount; index += 1) {
    const time = video.duration * ((index + 0.5) / frameCount);
    setProgress(`Sampling video frame ${index + 1} of ${frameCount}...`);
    await seekVideo(video, time);
    drawToCanvas(video.videoWidth, video.videoHeight, video);
    frames.push(getFrameFeatures());
  }

  video.currentTime = 0;
  return scoreFeatures({ frames, duration: video.duration, metadata });
}

function drawToCanvas(sourceWidth, sourceHeight, source) {
  const maxSide = 720;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
}

function getFrameFeatures() {
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const step = 4;
  const block = 8;
  let total = 0;
  let edgeEnergy = 0;
  let highFrequencyNoise = 0;
  let saturationTotal = 0;
  let skinLikeCount = 0;
  let leftLight = 0;
  let rightLight = 0;
  let rgDiffTotal = 0;
  let rbDiffTotal = 0;
  let gbDiffTotal = 0;
  let blockMismatch = 0;
  let blockSamples = 0;
  const histogram = new Array(16).fill(0);

  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      const index = (y * width + x) * 4;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      const luma = luminance(r, g, b);
      const lumaRight = luminanceAt(data, width, x + 1, y);
      const lumaDown = luminanceAt(data, width, x, y + 1);
      const lumaLeft = luminanceAt(data, width, x - 1, y);
      const lumaUp = luminanceAt(data, width, x, y - 1);
      const edge = Math.abs(luma - lumaRight) + Math.abs(luma - lumaDown);
      const localNoise = Math.abs(luma * 4 - lumaRight - lumaDown - lumaLeft - lumaUp);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const saturation = max === 0 ? 0 : (max - min) / max;

      total += 1;
      edgeEnergy += edge;
      highFrequencyNoise += localNoise;
      saturationTotal += saturation;
      rgDiffTotal += Math.abs(r - g);
      rbDiffTotal += Math.abs(r - b);
      gbDiffTotal += Math.abs(g - b);
      histogram[Math.min(15, Math.floor(luma / 16))] += 1;

      if (x < width / 2) leftLight += luma;
      else rightLight += luma;

      if (r > 95 && g > 40 && b > 20 && r > b && max - min > 15 && saturation > 0.18) {
        skinLikeCount += 1;
      }
    }
  }

  for (let y = block; y < height - block; y += block) {
    for (let x = block; x < width - block; x += block) {
      const center = luminanceAt(data, width, x, y);
      const boundary = luminanceAt(data, width, x - 1, y);
      const inside = luminanceAt(data, width, x - 2, y);
      blockMismatch += Math.max(0, Math.abs(center - boundary) - Math.abs(boundary - inside));
      blockSamples += 1;
    }
  }

  const entropy = histogramEntropy(histogram);
  const avgEdge = edgeEnergy / Math.max(total, 1);
  const avgNoise = highFrequencyNoise / Math.max(total, 1);
  const avgSaturation = saturationTotal / Math.max(total, 1);
  const avgColorSeparation = (rgDiffTotal + rbDiffTotal + gbDiffTotal) / Math.max(total * 3, 1);
  const lightingGap = Math.abs(leftLight - rightLight) / Math.max(leftLight + rightLight, 1);
  const histogramPeak = Math.max(...histogram) / Math.max(total, 1);
  const lowMicroTexture = clamp01((18 - avgNoise) / 18);
  const flatDetail = clamp01((3.35 - entropy) / 1.35);
  const syntheticSmoothness = clamp01(lowMicroTexture * 0.64 + flatDetail * 0.36);
  const colorRegularity = clamp01((histogramPeak - 0.24) / 0.3 + (avgSaturation - 0.5) * 0.35);

  return {
    textureNoise: clamp01((avgNoise - 16) / 58),
    compressionMismatch: clamp01((blockMismatch / Math.max(blockSamples, 1) - 1.8) / 11),
    lightingImbalance: clamp01((lightingGap - 0.05) / 0.28),
    flatDetail,
    edgeInconsistency: clamp01((avgNoise / Math.max(avgEdge, 1) - 1.15) / 2.1),
    syntheticSmoothness,
    colorRegularity,
    colorSeparation: clamp01(avgColorSeparation / 96),
    edgeEnergy: clamp01(avgEdge / 80),
    skinCoverage: skinLikeCount / Math.max(total, 1),
    saturation: avgSaturation,
    lumaMean: (leftLight + rightLight) / Math.max(total, 1),
  };
}

function scoreFeatures({ frames, duration, metadata }) {
  const average = averageFeatures(frames);
  const flicker = calculateFlicker(frames);
  const temporalStability = calculateTemporalStability(frames);
  const naturalCameraEvidence = calculateNaturalCameraEvidence(average, duration);
  const syntheticSurface = clamp01(
    average.syntheticSmoothness * 0.5 +
      average.flatDetail * 0.25 +
      average.colorRegularity * 0.2 +
      Math.max(0, average.edgeEnergy - average.textureNoise) * 0.05,
  );
  const skinWeight = average.skinCoverage > 0.04 ? 1 : 0.9;
  const videoWeight = duration > 0 ? 1 : 0.72;
  const tooCleanVideo = duration > 0 ? clamp01((syntheticSurface - 0.16) / 0.32) * (1 - naturalCameraEvidence) : 0;
  const metadataBoost = metadata?.score || 0;
  const filenameAiHint = metadata?.filenameScore || 0;
  const realCameraBoost = metadata?.cameraScore || 0;
  const filenameRealHint = metadata?.filenameRealScore || 0;
  const longVideoEvidence = duration >= 3600 ? 0.65 : duration >= 600 ? 0.38 : duration >= 120 ? 0.18 : 0;
  const realWorldEvidence = clamp01(
    naturalCameraEvidence + realCameraBoost / 80 + filenameRealHint / 80 + longVideoEvidence,
  );
  const aiVideoSignal =
    duration > 0
      ? Math.max(flicker * syntheticSurface, temporalStability * syntheticSurface, tooCleanVideo)
      : syntheticSurface * 0.55;

  const rawScore =
    average.textureNoise * average.edgeInconsistency * 5 * skinWeight +
    average.compressionMismatch * 2 +
    average.lightingImbalance * 6 * skinWeight +
    average.edgeInconsistency * 7 +
    average.flatDetail * 24 +
    syntheticSurface * 46 +
    average.colorRegularity * 18 +
    aiVideoSignal * 58 * videoWeight +
    metadataBoost -
    realWorldEvidence * 76;

  const realVideoCap = calculateRealVideoCap({
    duration,
    metadataBoost,
    filenameAiHint,
    realWorldEvidence,
    tooCleanVideo,
  });
  const aiMetadataFloor = metadataBoost >= 34 ? 72 : filenameAiHint >= 28 ? 45 : 0;
  const aiVideoFloor =
    duration > 0 && tooCleanVideo > 0.5 && realWorldEvidence < 0.36 && duration < 600 ? 52 : 0;
  const realMediaCeiling = duration > 0 && (realCameraBoost >= 28 || filenameRealHint >= 28) && metadataBoost === 0 ? 18 : 100;
  const score = Math.min(
    Math.max(aiMetadataFloor, aiVideoFloor, Math.min(rawScore, realVideoCap)),
    realMediaCeiling,
  );

  const normalizedScore = Math.round(clamp(score, 0, 100));
  const signals = buildSignals(
    average,
    flicker,
    temporalStability,
    syntheticSurface,
    duration,
    metadata,
    realWorldEvidence,
    tooCleanVideo,
    longVideoEvidence,
  );

  return {
    score: normalizedScore,
    metrics: {
      texture: Math.round(Math.max(average.textureNoise, syntheticSurface) * 100),
      compression: Math.round(average.compressionMismatch * 100),
      lighting: Math.round(average.lightingImbalance * 100),
      flicker: Math.round(Math.max(flicker, temporalStability * syntheticSurface) * 100),
    },
    signals,
  };
}

function buildSignals(
  features,
  flicker,
  temporalStability,
  syntheticSurface,
  duration,
  metadata,
  realWorldEvidence,
  tooCleanVideo,
  longVideoEvidence,
) {
  const signals = [];

  if (metadata?.matches?.length) {
    signals.push(`File metadata contains AI-generation hints: ${metadata.matches.slice(0, 3).join(", ")}.`);
  }
  if (metadata?.filenameMatches?.length) {
    signals.push(`The filename suggests generated media: ${metadata.filenameMatches.slice(0, 2).join(", ")}.`);
  }
  if (metadata?.cameraMatches?.length) {
    signals.push(`Camera/editor metadata suggests real captured media: ${metadata.cameraMatches.slice(0, 2).join(", ")}.`);
  }
  if (metadata?.filenameRealMatches?.length) {
    signals.push(`The filename suggests real media: ${metadata.filenameRealMatches.slice(0, 2).join(", ")}.`);
  }
  if (features.textureNoise > 0.62 && features.edgeInconsistency > 0.45) {
    signals.push("Fine texture varies more than nearby edges usually support.");
  }
  if (features.compressionMismatch > 0.5) {
    signals.push("Block-level compression artifacts are uneven across sampled areas.");
  }
  if (features.lightingImbalance > 0.5) {
    signals.push("Left and right brightness distribution is noticeably unbalanced.");
  }
  if (features.edgeInconsistency > 0.5) {
    signals.push("High-frequency detail does not line up cleanly with visible edges.");
  }
  if (features.flatDetail > 0.55 && realWorldEvidence < 0.5) {
    signals.push("Some regions look unusually smooth or low-detail.");
  }
  if (syntheticSurface > 0.48) {
    signals.push("The media has a synthetic-looking smoothness/color pattern seen in many AI renders.");
  }
  if (features.colorRegularity > 0.5) {
    signals.push("Color distribution is unusually regular, which can happen in generated video.");
  }
  if (duration === 0 && syntheticSurface > 0.34 && features.flatDetail > 0.34) {
    signals.push("Still image has clean synthetic surface detail with less natural camera texture than expected.");
  }
  if (duration > 0 && flicker > 0.35) {
    signals.push("Sampled frames show temporal flicker in color or brightness.");
  }
  if (duration > 0 && temporalStability > 0.68 && syntheticSurface > 0.38) {
    signals.push("Sampled frames are very stable while surface detail looks synthetic.");
  }
  if (duration > 0 && tooCleanVideo > 0.45) {
    signals.push("Video frames look unusually clean and synthetic compared with normal camera footage.");
  }
  if (duration > 0 && realWorldEvidence > 0.28 && tooCleanVideo < 0.68) {
    signals.push("Natural camera texture and ordinary video compression reduce the AI-risk score.");
  }
  if (duration >= 3600 && longVideoEvidence > 0 && !metadata?.matches?.length) {
    signals.push("Very long real-world video duration strongly lowers AI risk unless AI metadata is found.");
  } else if (duration >= 600 && longVideoEvidence > 0 && !metadata?.matches?.length) {
    signals.push("Long video duration lowers AI risk because short AI-generation clips are more common.");
  }
  if (features.skinCoverage < 0.035) {
    signals.push("No strong face/skin region was detected, so this is treated as a general AI-media check.");
  }
  if (signals.length === 0) {
    signals.push("No strong manipulation signal was found by these local checks, but this does not prove the file is real.");
  }

  return signals;
}

function calculateRealVideoCap({ duration, metadataBoost, filenameAiHint, realWorldEvidence, tooCleanVideo }) {
  if (duration <= 0 || metadataBoost >= 34 || filenameAiHint >= 38) return 100;
  if (duration >= 3600) return 12;
  if (duration >= 600 && tooCleanVideo < 0.8) return 18;
  if (realWorldEvidence > 0.28 && tooCleanVideo < 0.68) return 24;
  return 100;
}

function calculateNaturalCameraEvidence(features, duration) {
  if (duration <= 0) return 0;

  const naturalTexture = clamp01((features.textureNoise - 0.16) / 0.46);
  const visibleDetail = clamp01((features.edgeEnergy - 0.12) / 0.45);
  const ordinaryCompression = clamp01(features.compressionMismatch / 0.7);
  const notTooSmooth = 1 - clamp01(features.syntheticSmoothness * 1.25);
  const colorVariety = 1 - clamp01((features.colorRegularity - 0.22) / 0.56);

  return clamp01(
    naturalTexture * 0.28 +
      visibleDetail * 0.22 +
      ordinaryCompression * 0.18 +
      notTooSmooth * 0.22 +
      colorVariety * 0.1,
  );
}

async function scanFileMetadata(file) {
  const bytesToRead = Math.min(file.size, 3 * 1024 * 1024);
  const head = await file.slice(0, bytesToRead).text();
  const tailStart = Math.max(0, file.size - bytesToRead);
  const tail = tailStart > 0 ? await file.slice(tailStart, file.size).text() : "";
  const fileName = file.name.toLowerCase();
  const text = `${file.name}\n${head}\n${tail}`;
  const lowerText = text.toLowerCase();
  const indicators = [
    { label: "Stable Diffusion", pattern: "stable diffusion", weight: 42 },
    { label: "ComfyUI", pattern: "comfyui", weight: 42 },
    { label: "Automatic1111", pattern: "automatic1111", weight: 40 },
    { label: "Midjourney", pattern: "midjourney", weight: 42 },
    { label: "DALL-E", pattern: "dall-e", weight: 42 },
    { label: "OpenAI generator", pattern: "openai", weight: 34 },
    { label: "ChatGPT image", pattern: "chatgpt", weight: 34 },
    { label: "Runway", pattern: "runway", weight: 34 },
    { label: "Pika", pattern: "pika", weight: 30 },
    { label: "Sora", pattern: "sora", weight: 30 },
    { label: "Prompt metadata", pattern: "negative prompt", weight: 34 },
    { label: "Prompt metadata", pattern: "\"prompt\"", weight: 26 },
    { label: "AI workflow metadata", pattern: "workflow", weight: 18 },
    { label: "Generation parameters", pattern: "cfg scale", weight: 36 },
    { label: "Generation seed", pattern: "seed:", weight: 20 },
    { label: "Generated media marker", pattern: "ai-generated", weight: 42 },
  ];
  const matches = [];
  const filenameMatches = [];
  const cameraMatches = [];
  const filenameRealMatches = [];
  let score = 0;
  let filenameScore = 0;
  let cameraScore = 0;
  let filenameRealScore = 0;

  for (const indicator of indicators) {
    if (lowerText.includes(indicator.pattern)) {
      if (!matches.includes(indicator.label)) {
        matches.push(indicator.label);
      }
      score = Math.max(score, indicator.weight);
    }
  }

  if (matches.length > 1) {
    score = Math.min(55, score + 8);
  }

  const filenameIndicators = [
    { label: "AI", pattern: /(^|[^a-z0-9])ai([^a-z0-9]|$)/, weight: 36 },
    { label: "AI made", pattern: /ai[-_\s]*(made|video|generated|create|created)/, weight: 46 },
    { label: "Generated", pattern: /generated|generation|gen[-_\s]*video/, weight: 42 },
    { label: "Synthetic", pattern: /synthetic/, weight: 38 },
    { label: "Deepfake", pattern: /deepfake|deep[-_\s]*fake/, weight: 50 },
    { label: "Runway", pattern: /runway/, weight: 42 },
    { label: "Pika", pattern: /pika/, weight: 38 },
    { label: "Sora", pattern: /sora/, weight: 38 },
  ];

  for (const indicator of filenameIndicators) {
    if (indicator.pattern.test(fileName)) {
      filenameMatches.push(indicator.label);
      filenameScore = Math.max(filenameScore, indicator.weight);
    }
  }

  const cameraIndicators = [
    { label: "iPhone", pattern: "iphone", weight: 34 },
    { label: "Samsung", pattern: "samsung", weight: 34 },
    { label: "Canon", pattern: "canon", weight: 34 },
    { label: "Nikon", pattern: "nikon", weight: 34 },
    { label: "Sony camera", pattern: "sony", weight: 28 },
    { label: "GoPro", pattern: "gopro", weight: 34 },
    { label: "Xiaomi", pattern: "xiaomi", weight: 30 },
    { label: "OPPO", pattern: "oppo", weight: 30 },
    { label: "Vivo", pattern: "vivo", weight: 30 },
    { label: "Realme", pattern: "realme", weight: 30 },
    { label: "Camera metadata", pattern: "make", weight: 18 },
    { label: "Lens metadata", pattern: "lens", weight: 18 },
  ];

  for (const indicator of cameraIndicators) {
    if (lowerText.includes(indicator.pattern)) {
      if (!cameraMatches.includes(indicator.label)) {
        cameraMatches.push(indicator.label);
      }
      cameraScore = Math.max(cameraScore, indicator.weight);
    }
  }

  const filenameRealIndicators = [
    { label: "Real", pattern: /(^|[^a-z0-9])real([^a-z0-9]|$)/, weight: 36 },
    { label: "Original", pattern: /original|camera|captured|recorded/, weight: 34 },
    { label: "Phone video", pattern: /phone|mobile|iphone|samsung|camera/, weight: 32 },
  ];

  for (const indicator of filenameRealIndicators) {
    if (indicator.pattern.test(fileName)) {
      filenameRealMatches.push(indicator.label);
      filenameRealScore = Math.max(filenameRealScore, indicator.weight);
    }
  }

  return {
    matches,
    score,
    filenameMatches,
    filenameScore,
    cameraMatches,
    cameraScore,
    filenameRealMatches,
    filenameRealScore,
  };
}

function averageFeatures(frames) {
  const totals = {};
  for (const frame of frames) {
    for (const [key, value] of Object.entries(frame)) {
      totals[key] = (totals[key] || 0) + value;
    }
  }

  const averaged = {};
  for (const [key, value] of Object.entries(totals)) {
    averaged[key] = value / frames.length;
  }
  return averaged;
}

function calculateFlicker(frames) {
  if (frames.length < 2) return 0;

  let totalDelta = 0;
  for (let index = 1; index < frames.length; index += 1) {
    totalDelta +=
      Math.abs(frames[index].lumaMean - frames[index - 1].lumaMean) / 120 +
      Math.abs(frames[index].saturation - frames[index - 1].saturation) * 1.8 +
      Math.abs(frames[index].textureNoise - frames[index - 1].textureNoise) * 0.8;
  }

  return clamp01(totalDelta / (frames.length - 1));
}

function calculateTemporalStability(frames) {
  if (frames.length < 4) return 0;

  let totalDelta = 0;
  for (let index = 1; index < frames.length; index += 1) {
    totalDelta +=
      Math.abs(frames[index].lumaMean - frames[index - 1].lumaMean) / 80 +
      Math.abs(frames[index].saturation - frames[index - 1].saturation) * 2.2 +
      Math.abs(frames[index].syntheticSmoothness - frames[index - 1].syntheticSmoothness) * 1.8 +
      Math.abs(frames[index].colorRegularity - frames[index - 1].colorRegularity) * 1.6;
  }

  const averageDelta = totalDelta / (frames.length - 1);
  return clamp01((0.28 - averageDelta) / 0.28);
}

function renderResult(result, status, fileName = "", fileType = "") {
  const { score, metrics, signals } = result;
  currentAnalysis = fileName ? result : null;
  const color = score >= 68 ? "var(--danger)" : score >= 38 ? "var(--warn)" : "var(--accent)";
  const label = score >= 68 ? "High risk" : score >= 38 ? "Review carefully" : "Inconclusive";
  const verdict =
    score >= 68 ? "Likely AI/manipulated" : score >= 38 ? "Possibly AI/manipulated" : "No strong signal detected";

  scoreValue.textContent = `${score}%`;
  scoreLabel.textContent = label;
  scoreArc.style.stroke = color;
  scoreArc.style.strokeDashoffset = String(RING_LENGTH - (RING_LENGTH * score) / 100);
  verdictDot.style.background = color;
  verdictText.textContent = verdict;
  textureMeter.value = metrics.texture;
  compressionMeter.value = metrics.compression;
  lightingMeter.value = metrics.lighting;
  flickerMeter.value = metrics.flicker;
  signalList.innerHTML = "";
  for (const signal of signals) {
    const item = document.createElement("li");
    item.textContent = signal;
    signalList.append(item);
  }
  setProgress(status);
  updateTruthCheck();

  if (fileName) {
    addReport({
      fileName,
      fileType,
      score,
      label,
      verdict,
      signals,
      createdAt: new Date(),
    });
  }
}

function emptyResult(signals) {
  return {
    score: 0,
    metrics: { texture: 0, compression: 0, lighting: 0, flicker: 0 },
    signals,
  };
}

function reset() {
  resetMedia();
  currentFileName = "";
  currentAnalysis = null;
  selectedTruth = null;
  dropZone.classList.remove("hidden");
  analysisView.classList.add("hidden");
  fileInput.value = "";
  renderResult(emptyResult([`${DETECTOR_VERSION} loaded. Choose a file to begin.`]), "Ready");
  updateTruthCheck();
}

function resetMedia() {
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }
  imagePreview.removeAttribute("src");
  videoPreview.removeAttribute("src");
  imagePreview.classList.add("hidden");
  videoPreview.classList.add("hidden");
}

function showAnalysis() {
  dropZone.classList.add("hidden");
  analysisView.classList.remove("hidden");
}

function setProgress(message) {
  progressText.textContent = message;
}

function addReport(report) {
  reports = [report, ...reports].slice(0, 6);
  renderReports();
}

function renderReports() {
  reportList.innerHTML = "";

  if (reports.length === 0) {
    const empty = document.createElement("article");
    empty.className = "empty-report";
    empty.innerHTML = "<strong>No reports yet</strong><span>Analyze a file to create a local report summary.</span>";
    reportList.append(empty);
    return;
  }

  for (const report of reports) {
    const article = document.createElement("article");
    article.className = "report-card";

    const header = document.createElement("header");
    const title = document.createElement("strong");
    const score = document.createElement("strong");
    title.textContent = report.fileName;
    score.textContent = `${report.score}%`;
    header.append(title, score);

    const meta = document.createElement("span");
    meta.textContent = `${report.fileType} - ${report.verdict} - ${report.createdAt.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;

    const signal = document.createElement("span");
    signal.textContent = report.signals[0] || "No major signal found.";

    article.append(header, meta, signal);
    reportList.append(article);
  }
}

function setActiveNav() {
  const hash = window.location.hash || "#analyze";
  for (const link of navLinks) {
    link.classList.toggle("active", link.getAttribute("href") === hash);
  }
}

function setTruth(value) {
  selectedTruth = value;
  updateTruthCheck();
}

function updateTruthCheck() {
  for (const button of truthButtons) {
    button.classList.toggle("active", button.dataset.truth === selectedTruth);
  }

  if (!selectedTruth) {
    truthStatus.textContent = currentAnalysis ? "Select Real or AI-made" : "Choose after analysis";
    truthStatus.className = "truth-status";
    return;
  }

  if (!currentAnalysis) {
    truthStatus.textContent = "Analyze a file first";
    truthStatus.className = "truth-status";
    return;
  }

  const predictedTruth = currentAnalysis.score >= 38 ? "ai" : "real";
  const isCorrect = predictedTruth === selectedTruth;
  truthStatus.textContent = isCorrect ? "Correct result" : "Incorrect result";
  truthStatus.className = `truth-status ${isCorrect ? "correct" : "incorrect"}`;
}

function waitForVideoMetadata(video) {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 1) {
      resolve();
      return;
    }
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("The video could not be loaded."));
  });
}

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Video seeking timed out.")), 8000);
    video.onseeked = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    video.currentTime = Math.min(Math.max(time, 0), Math.max(video.duration - 0.05, 0));
  });
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function luminanceAt(data, width, x, y) {
  const index = (y * width + x) * 4;
  return luminance(data[index], data[index + 1], data[index + 2]);
}

function histogramEntropy(histogram) {
  const total = histogram.reduce((sum, value) => sum + value, 0);
  if (!total) return 0;

  return histogram.reduce((entropy, value) => {
    if (!value) return entropy;
    const probability = value / total;
    return entropy - probability * Math.log2(probability);
  }, 0);
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

renderResult(emptyResult([`${DETECTOR_VERSION} loaded. Choose a file to begin.`]), "Ready");
renderReports();
setActiveNav();
